import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { check } from '../errors.ts'
import { inspect } from './checkout.ts'
import { assertActive, payment, unavailable } from './ledger.ts'
import type { CheckoutGateway, Payment } from './types.ts'
import { toIntent } from './types.ts'

function resolution(store: Store, row: Payment, reason: 'unissued' | 'partial' | 'loss') {
  store.run(
    `INSERT INTO payment_resolutions VALUES(?,?,?,?) ON CONFLICT(reference)
    DO UPDATE SET revision=excluded.revision,reason=excluded.reason,confirmed_at=excluded.confirmed_at`,
    row.reference,
    row.revision,
    reason,
    now(),
  )
}

function unchanged(store: Store, row: Payment) {
  check(
    payment(store, row.reference, row.mode).revision === row.revision,
    'Payment facts changed. Review the payment again.',
  )
}

/** A failed POST may have created a payable link. Require operator confirmation and a successful
 * authenticated empty lookup in the original Route account well after the one-hour link lifetime. */
export async function confirmMissing(store: Store, gateway: CheckoutGateway, row: Payment) {
  check(
    (row.status === 'creating' || row.status === 'processing') &&
      row.product &&
      !row.link_id &&
      !row.payment_id &&
      !row.order_id &&
      !row.transfer_id &&
      Date.now() - Date.parse(row.created_at) >= 86_400_000,
    'Only an unissued reservation older than a day can be retired.',
  )
  assertActive(await gateway.active(row.account, row.product).catch(unavailable))
  check(
    (await gateway.inspect(toIntent(row)).catch(unavailable)) === null,
    'A provider link exists. Sync the payment instead.',
  )
  store.transaction(() => {
    unchanged(store, row)
    store.run(
      "UPDATE payments SET status='cancelled',updated_at=?,revision=revision+1 WHERE reference=?",
      now(),
      row.reference,
    )
    resolution(store, payment(store, row.reference, row.mode), 'unissued')
  })
  return 'Unissued reservation cancelled. The original reference cannot be used for another checkout.'
}

function pendingCases(store: Store, ref: string) {
  return store
    .all<{ dispute_id: string }>(
      'SELECT dispute_id FROM payment_disputes WHERE reference=? AND resolved=0 ORDER BY dispute_id',
      ref,
    )
    .map((c) => c.dispute_id)
}

/** Permit account closure following operator reconciliation without rewriting the fee history,
 * claiming receipt, or permitting a second checkout. Later disputes and new refund facts revoke it. */
export async function confirmOutcome(store: Store, gateway: CheckoutGateway, row: Payment) {
  check(
    row.payment_id && (row.status === 'partially_refunded' || row.status === 'disputed'),
    'Choose a partial refund or a final dispute loss.',
  )
  const cases = pendingCases(store, row.reference)
  const current = await inspect(gateway, row)
  check(
    current.linkId === row.link_id &&
      current.orderId === row.order_id &&
      current.paymentId === row.payment_id &&
      (!current.transferId || current.transferId === row.transfer_id),
    'Provider identifiers changed. Sync the payment first.',
  )
  if (row.status === 'partially_refunded') {
    check(
      !cases.length &&
        current.status === 'partially_refunded' &&
        current.refunded === row.refunded &&
        row.refunded > 0 &&
        row.refunded < row.amount,
      'Confirm the outstanding refund with the provider first.',
    )
  } else {
    check(
      cases.length && gateway.loss && ['settled', 'partially_refunded', 'refunded'].includes(current.status),
      'All outstanding cases must be final with no unresolved transfers.',
    )
    for (const id of cases)
      check(
        await gateway.loss(id, row.payment_id).catch(unavailable),
        'The provider has not confirmed a final loss.',
      )
  }
  store.transaction(() => {
    unchanged(store, row)
    check(
      cases.join(',') === pendingCases(store, row.reference).join(','),
      'Dispute facts changed. Review the payment again.',
    )
    resolution(store, row, row.status === 'disputed' ? 'loss' : 'partial')
  })
  return 'Outcome recorded for account closure. The payment status and receipt are unchanged.'
}
