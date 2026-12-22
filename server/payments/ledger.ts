import { createHash } from 'node:crypto'
import type { PaymentState } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { check, missing, Problem } from '../errors.ts'
import type { Mode, Observation, Payment } from './types.ts'

export function payment(store: Store, ref: string, mode: Mode) {
  const row = store.one<Payment>('SELECT * FROM payments WHERE reference=? AND mode=?', ref, mode)
  missing(row, 'Payment')
  return row
}

/** Stable across transport retries and restores. The provider enforces unique link references. */
export function reserve(
  store: Store,
  request: Pick<Payment, 'collab' | 'payer' | 'maker' | 'version' | 'mode' | 'account' | 'amount'> & {
    product: string
  },
) {
  const { collab, payer, maker, version, mode, account, product, amount } = request
  const reference =
    'ff_' +
    createHash('sha256')
      .update(mode + '|' + collab)
      .digest('hex')
      .slice(0, 36)
  const at = now()
  store.run(
    `INSERT INTO payments(reference,collab,payer,maker,version,mode,account,product,amount,status,created_at,updated_at)
   VALUES(?,?,?,?,?,?,?,?,?,'creating',?,?)`,
    reference,
    collab,
    payer,
    maker,
    version,
    mode,
    account,
    product,
    amount,
    at,
    at,
  )
  return payment(store, reference, mode)
}

export function unavailable(): never {
  throw new Problem(
    503,
    'PAYMENT_UNAVAILABLE',
    'Provider status is unavailable. Refresh this payment before paying again.',
  )
}

export function validUrl(url?: string): url is string {
  return Boolean(
    url &&
    url.length <= 500 &&
    /^https:\/\/(?:rzp\.io|rzp\.it|(?:www\.)?razorpay\.com)\/[a-zA-Z0-9/_-]+$/.test(url),
  )
}

const rank: Partial<Record<PaymentState, number>> = {
  captured: 1,
  transferred: 2,
  settled: 3,
  partially_refunded: 4,
  refunded: 5,
}

function nextStatus(old: PaymentState, value: PaymentState): PaymentState {
  if (old === 'review' || old === 'disputed') return old
  if (old === 'cancelled' || old === 'expired') {
    return rank[value] || value === 'review' || value === 'processing' || value === 'disputed'
      ? 'review'
      : old
  }
  if (rank[old] && (value === 'cancelled' || value === 'expired')) return 'review'
  if (value === 'review' || value === 'disputed') return value
  return (rank[old] ?? 0) > (rank[value] ?? 0) ? old : value
}

function inconsistent(row: Payment, value: Observation) {
  if (
    value.refunded !== undefined &&
    (!Number.isSafeInteger(value.refunded) || value.refunded < 0 || value.refunded > row.amount)
  )
    return true
  if (
    row.payment_id &&
    (row.status === 'disputed' || row.status === 'review') &&
    ['open', 'expired', 'cancelled'].includes(value.status)
  )
    return true
  if (value.status === 'open' && !validUrl(value.url)) return true
  if (value.status !== 'review' && !value.linkId) return true
  if (rank[value.status] && (!value.orderId || !value.paymentId)) return true
  if ((value.status === 'transferred' || value.status === 'settled') && !value.transferId) return true
  return Boolean(
    (value.linkId && row.link_id && value.linkId !== row.link_id) ||
    (value.orderId && row.order_id && value.orderId !== row.order_id) ||
    (value.paymentId && row.payment_id && value.paymentId !== row.payment_id) ||
    (value.transferId && row.transfer_id && value.transferId !== row.transfer_id),
  )
}

/** Caller holds a short write transaction after the provider has responded. Late reads cannot
 * downgrade confirmed capture, transfer, settlement or refund, or clear a dispute. */
export function record(store: Store, base: Payment, value: Observation, release = false) {
  const row = payment(store, base.reference, base.mode)
  const collision = store.one(
    `SELECT 1 FROM payments WHERE mode=? AND reference<>?
    AND (link_id=? OR order_id=? OR payment_id=? OR transfer_id=?)`,
    row.mode,
    row.reference,
    value.linkId ?? null,
    value.orderId ?? null,
    value.paymentId ?? null,
    value.transferId ?? null,
  )
  const hold = store.one('SELECT 1 FROM payment_disputes WHERE reference=? AND resolved=0', row.reference)
  const changed = base.revision !== row.revision
  const releaseHold = release && !changed && (row.status === 'review' || row.status === 'disputed')
  const bad =
    Boolean(collision) || inconsistent(row, value) || (releaseHold && row.refunded > (value.refunded ?? 0))
  const previous = releaseHold ? 'processing' : row.status
  const status = bad ? 'review' : hold ? 'disputed' : nextStatus(previous, value.status)
  const facts: Partial<Observation> = bad ? {} : value
  const args = [
    facts.linkId ?? row.link_id,
    facts.orderId ?? row.order_id,
    facts.paymentId ?? row.payment_id,
    facts.transferId ?? row.transfer_id,
  ]
  const refunded = Math.max(row.refunded, facts.refunded ?? 0)
  if (
    status === row.status &&
    refunded === row.refunded &&
    args.every((v, i) => v === [row.link_id, row.order_id, row.payment_id, row.transfer_id][i])
  )
    return row
  store.run(
    `UPDATE payments SET status=?,link_id=?,order_id=?,payment_id=?,transfer_id=?,refunded=?,revision=revision+1,updated_at=?
    WHERE reference=?`,
    status,
    ...args,
    refunded,
    now(),
    row.reference,
  )
  return payment(store, row.reference, row.mode)
}

export function assertActive(active: boolean) {
  check(
    active,
    'The creator’s payment account is unavailable. Please contact support.',
    409,
    'PAYOUT_INACTIVE',
  )
}
