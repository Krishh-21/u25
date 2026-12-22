import type { Store } from '../db/store.ts'
import { check } from '../errors.ts'
import { attention, disconnectPayout, linkPayout } from './access.ts'
import { inspect } from './checkout.ts'
import { payment, record, unavailable } from './ledger.ts'
import { confirmMissing, confirmOutcome } from './outcomes.ts'
import type { CheckoutGateway } from './types.ts'
import { toIntent } from './types.ts'

export async function paymentCommand(store: Store, args: string[], gateway?: CheckoutGateway) {
  const [action, id, account, product] = args
  if (action === 'attention' && args.length === 1) return attention(store)
  if (action === 'list' && args.length === 1) {
    return store.all<{ reference: string; status: string; updated_at: string; mode: string }>(
      'SELECT reference,mode,status,updated_at FROM payments ORDER BY updated_at DESC',
    )
  }
  if (action === 'unlink' && args.length === 2) {
    disconnectPayout(store, id)
    return 'Creator account unlinked. Check and cancel any outstanding provider links.'
  }
  check(gateway, 'Enable payments to use provider commands.')
  if (action === 'link' && args.length === 4) {
    await linkPayout(store, gateway, id, account, product)
    return 'Creator linked to an active Route account.'
  }
  if (action === 'confirm-missing' || action === 'confirm-outcome') {
    check(
      args.length === 3 && account === 'dashboard-checked',
      'Review the provider dashboard and follow the exceptional payment procedure.',
    )
    const row = payment(store, id, gateway.mode)
    return action === 'confirm-missing'
      ? confirmMissing(store, gateway, row)
      : confirmOutcome(store, gateway, row)
  }
  check(
    ['sync', 'verify', 'cancel'].includes(action) && args.length === 2,
    'Select payments list, attention, link MEMBER ACCOUNT PRODUCT, unlink MEMBER, sync REFERENCE, verify REFERENCE or cancel REFERENCE.',
  )
  const row = payment(store, id, gateway.mode)
  check(action !== 'cancel' || (row.status === 'open' && row.link_id), 'Only an open link can be cancelled.')
  const result =
    action === 'cancel' ? await gateway.cancel(toIntent(row)).catch(unavailable) : await inspect(gateway, row)
  const cleared: string[] = []
  if (action === 'verify' && gateway.cleared && row.payment_id) {
    const disputes = store.all<{ dispute_id: string }>(
      'SELECT dispute_id FROM payment_disputes WHERE reference=? AND resolved=0',
      row.reference,
    )
    for (const { dispute_id } of disputes) {
      if (await gateway.cleared(dispute_id, row.payment_id).catch(unavailable)) cleared.push(dispute_id)
    }
  }
  const saved = store.transaction(() => {
    for (const resolved of cleared)
      store.run(
        'UPDATE payment_disputes SET resolved=1 WHERE reference=? AND dispute_id=?',
        row.reference,
        resolved,
      )
    return record(store, row, result, action === 'verify')
  })
  return { reference: saved.reference, status: saved.status }
}
