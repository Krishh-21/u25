import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { check, Problem } from '../errors.ts'
import { inspect } from './checkout.ts'
import { payment, record, unavailable } from './ledger.ts'
import { disputeId, paymentId } from './provider.ts'
import type { CheckoutGateway, Mode, Observation, Payment } from './types.ts'

const supported =
  /^(?:payment_link\.(?:paid|partially_paid|cancelled|expired)|payment\.(?:captured|refunded|dispute\.(?:created|under_review|action_required|won|lost|closed))|transfer\.(?:processed|failed|reversed)|refund\.(?:created|failed|processed)|order\.paid)$/
const field = z.string().max(100).nullish()
const entity = z
  .object({
    entity: z.object({ id: field, reference_id: field, payment_id: field, order_id: field, source: field }),
  })
  .optional()
const envelope = z.object({
  event: z.string().max(80),
  payload: z.object({
    payment_link: entity,
    payment: entity,
    order: entity,
    transfer: entity,
    refund: entity,
    dispute: entity,
  }),
})

function parse(raw: Buffer) {
  try {
    return envelope.parse(JSON.parse(raw.toString('utf8')))
  } catch {
    throw new Problem(400, 'BAD_EVENT', 'Invalid payment event.')
  }
}

function unique(...items: (string | null | undefined)[]) {
  const values = new Set(items.filter(Boolean))
  check(values.size <= 1, 'Conflicting event identifiers.')
  return values.values().next().value ?? null
}

function identity({ event, payload: p }: z.infer<typeof envelope>) {
  const source = p.transfer?.entity.source
  const order = p.order?.entity.id
  const dispute = p.dispute?.entity
  const id = unique(
    p.payment?.entity.id,
    p.refund?.entity.payment_id,
    dispute?.payment_id,
    source?.startsWith('pay_') ? source : null,
  )
  const refs = {
    reference: p.payment_link?.entity.reference_id ?? null,
    link: p.payment_link?.entity.id ?? null,
    payment: id,
    transfer: p.transfer?.entity.id ?? null,
    order: unique(
      p.payment_link?.entity.order_id,
      p.payment?.entity.order_id,
      source?.startsWith('order_') ? source : null,
      order && !order.startsWith('order_') ? 'order_' + order : order,
    ),
    dispute: event.startsWith('payment.dispute.') ? disputeId.parse(dispute?.id) : null,
  }
  check(
    refs.reference || refs.payment || refs.link || refs.order || refs.transfer,
    'Missing payment event identifiers.',
  )
  if (refs.payment) paymentId.parse(refs.payment)
  if (refs.dispute) check(refs.payment, 'Missing dispute payment.')
  return refs
}

async function locate(store: Store, gateway: CheckoutGateway, refs: ReturnType<typeof identity>) {
  const rows = store.all<Payment>(
    `SELECT * FROM payments WHERE mode=? AND
    (reference=? OR link_id=? OR order_id=? OR payment_id=? OR transfer_id=?)`,
    gateway.mode,
    refs.reference,
    refs.link,
    refs.order,
    refs.payment,
    refs.transfer,
  )
  check(rows.length <= 1, 'Conflicting event identifiers.')
  if (rows.length) return rows[0]
  // A capture, transfer or dispute may arrive before the link event. Ask the provider
  // to map an unknown payment back to a unique link reference instead of guessing.
  if (
    !gateway.referenceFor ||
    !refs.payment ||
    !store.one('SELECT 1 FROM payments WHERE mode=? AND payment_id IS NULL', gateway.mode)
  )
    return
  const ref = await gateway.referenceFor(refs.payment).catch(unavailable)
  if (ref) return store.one<Payment>('SELECT * FROM payments WHERE reference=? AND mode=?', ref, gateway.mode)
}

function validate(row: Payment, value: Observation, refs: ReturnType<typeof identity>, event: string) {
  unique(row.reference, refs.reference)
  unique(row.link_id, refs.link, value.linkId)
  unique(row.order_id, refs.order, value.orderId)
  unique(row.payment_id, refs.payment, value.paymentId)
  unique(row.transfer_id, refs.transfer, value.transferId)
  if (value.status === 'review' && !refs.dispute) return
  if (refs.dispute && value.paymentId !== refs.payment) unavailable()
  // Ask for redelivery while a capture or completed refund is ahead of the read API.
  if (
    (event === 'payment.captured' || event.endsWith('.paid')) &&
    (value.status === 'open' || value.status === 'processing')
  )
    unavailable()
  if (event === 'refund.processed' && value.status !== 'refunded' && value.status !== 'partially_refunded')
    unavailable()
}

function seen(store: Store, mode: Mode, id: string, digest: string) {
  const prior = store.one<{ digest: string }>(
    'SELECT digest FROM payment_events WHERE mode=? AND event_id=?',
    mode,
    id,
  )
  check(!prior || prior.digest === digest, 'Conflicting payment event ID.', 409, 'CONFLICT')
  return Boolean(prior || store.one('SELECT 1 FROM payment_events WHERE mode=? AND digest=?', mode, digest))
}

/** A signed loss notice for a known payment pauses receipt and closure immediately. It cannot
 * establish any positive financial outcome. Leave the event unconsumed until readback succeeds. */
function holdIfKnown(store: Store, row: Payment, refs: ReturnType<typeof identity>, event: string) {
  if (!row.payment_id || refs.payment !== row.payment_id) return row
  unique(row.reference, refs.reference)
  unique(row.link_id, refs.link)
  unique(row.order_id, refs.order)
  unique(row.transfer_id, refs.transfer)
  if (refs.dispute) {
    return store.transaction(() => {
      const result = store.run(
        'INSERT OR IGNORE INTO payment_disputes VALUES(?,?,0)',
        row.reference,
        refs.dispute!,
      )
      if (!result.changes) return row
      store.run('DELETE FROM payment_resolutions WHERE reference=?', row.reference)
      return record(store, row, { status: 'review' })
    })
  }
  if ((event === 'refund.created' || event === 'refund.processed') && row.status !== 'refunded') {
    return store.transaction(() => {
      // A dispute can keep the same status during the refund. Make stale operator observations
      // ineligible even in that case, before the next asynchronous read from the provider.
      store.run('DELETE FROM payment_resolutions WHERE reference=?', row.reference)
      store.run(
        'UPDATE payments SET revision=revision+1,updated_at=? WHERE reference=?',
        now(),
        row.reference,
      )
      return record(store, payment(store, row.reference, row.mode), { status: 'review' })
    })
  }
  return row
}

/** Authenticate original bytes first. Webhooks identify rows to pull from the provider.
 * The event payload alone never establishes that money moved. */
export async function webhook(
  store: Store,
  gateway: CheckoutGateway,
  raw: Buffer,
  signature: string,
  eventId: string,
) {
  check(
    Buffer.isBuffer(raw) && raw.length <= 131072 && gateway.verify(raw, signature),
    'Invalid payment signature.',
    401,
    'BAD_SIGNATURE',
  )
  check(/^[a-zA-Z0-9_-]{1,128}$/.test(eventId), 'Invalid payment event ID.')
  const data = parse(raw)
  if (!supported.test(data.event)) return
  const digest = createHash('sha256').update(raw).digest('hex')
  const processed = () => seen(store, gateway.mode, eventId, digest)
  if (processed()) return
  const refs = identity(data)
  const match = await locate(store, gateway, refs)
  if (!match || processed()) return
  const row = holdIfKnown(store, match, refs, data.event)
  const value = await inspect(gateway, row, data.event.startsWith('refund.'))
  validate(row, value, refs, data.event)
  const cleared =
    refs.dispute &&
    gateway.cleared &&
    value.paymentId &&
    (data.event.endsWith('.won') || data.event.endsWith('.closed'))
      ? await gateway.cleared(refs.dispute, value.paymentId).catch(unavailable)
      : false
  store.transaction(() => {
    if (processed()) return
    store.run(
      'INSERT INTO payment_events(mode,event_id,digest,reference,kind,received_at) VALUES(?,?,?,?,?,?)',
      gateway.mode,
      eventId,
      digest,
      row.reference,
      data.event,
      now(),
    )
    if (refs.dispute) {
      store.run('DELETE FROM payment_resolutions WHERE reference=?', row.reference)
      store.run(
        `INSERT INTO payment_disputes VALUES(?,?,?) ON CONFLICT(reference,dispute_id)
        DO UPDATE SET resolved=max(resolved,excluded.resolved)`,
        row.reference,
        refs.dispute,
        Number(cleared),
      )
    }
    const pendingRefund =
      data.event === 'refund.created' && value.status !== 'refunded' && value.status !== 'partially_refunded'
    const confirmedRefund =
      match.status !== 'review' &&
      row.status === 'review' &&
      (value.status === 'refunded' || value.status === 'partially_refunded')
    record(
      store,
      row,
      pendingRefund ? { ...value, status: 'review' } : value,
      confirmedRefund || (cleared && row.status === 'disputed'),
    )
  })
}
