import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { check } from '../errors.ts'
import { authorize, participantPayment } from './access.ts'
import { assertActive, record, reserve, unavailable, validUrl } from './ledger.ts'
import type { CheckoutGateway, Observation, Payment } from './types.ts'
import { toIntent } from './types.ts'

export async function inspect(gateway: CheckoutGateway, row: Payment, auditRefunds = false) {
  const intent = toIntent(row)
  const result = await gateway.inspect(auditRefunds ? { ...intent, auditRefunds } : intent).catch(unavailable)
  if (!result) unavailable()
  return result
}

async function create(store: Store, gateway: CheckoutGateway, row: Payment) {
  try {
    return await gateway.create(toIntent(row))
  } catch {
    // The POST might have reached the provider. Never repeat it after an ambiguous response.
    store.run(
      "UPDATE payments SET status='processing',revision=revision+1,updated_at=? WHERE reference=? AND status='creating'",
      now(),
      row.reference,
    )
    return unavailable()
  }
}

export async function checkout(
  store: Store,
  gateway: CheckoutGateway,
  actor: string,
  id: string,
  version: number,
  checkSession?: () => void,
) {
  const auth = () => {
    checkSession?.()
    return authorize(store, actor, id, version, gateway.mode)
  }
  const { current, target, amount } = auth()
  assertActive(await gateway.active(target.account, target.product).catch(unavailable))
  const row = store.transaction(() => {
    const latest = auth()
    check(
      latest.target.account === target.account &&
        latest.target.product === target.product &&
        latest.target.person === target.person &&
        latest.amount === amount &&
        latest.current?.reference === current?.reference,
      'Payment details changed. Review the agreement.',
      409,
      'CONFLICT',
    )
    return (
      latest.current ??
      reserve(store, {
        collab: id,
        payer: actor,
        maker: target.person,
        version,
        mode: gateway.mode,
        account: target.account,
        product: target.product,
        amount,
      })
    )
  })
  const result: Observation = current ? await inspect(gateway, row) : await create(store, gateway, row)
  const updated = store.transaction(() => record(store, row, result))
  check(
    updated.status === 'open' && result.status === 'open' && validUrl(result.url),
    'This checkout is unavailable. Refresh the payment status.',
    409,
    'PAYMENT_CHANGED',
  )
  auth()
  return { url: result.url }
}

export async function refreshPayment(store: Store, gateway: CheckoutGateway, actor: string, id: string) {
  const row = participantPayment(store, actor, id, gateway.mode)
  const result = await inspect(gateway, row)
  store.transaction(() => record(store, row, result))
}
