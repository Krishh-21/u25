import type { Collab } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { check, missing } from '../errors.ts'
import { getRecord } from '../market/history.ts'
import type { RecordState } from '../market/history.ts'
import { isBlocked } from '../market/safety.ts'
import { minorUnits } from '../terms.ts'
import type { CheckoutGateway, Mode, Payment } from './types.ts'

type Enabled = Mode | 'off' | boolean
type Binding = { person: string; mode: Mode; account: string; product: string }
const currentCreators = `
  FROM people p JOIN profile_checks k ON k.person=p.id AND k.status='approved'
  LEFT JOIN payout_accounts a ON a.person=p.id
  WHERE p.demo=0 AND p.role='creator' AND json_extract(p.fields,'$.published')=1
  AND k.name=json_extract(p.fields,'$.name')
  AND EXISTS (SELECT 1 FROM json_each(p.fields,'$.links') WHERE value=k.url)
  AND NOT EXISTS (SELECT 1 FROM closed_members WHERE person=p.id)
  AND NOT EXISTS (SELECT 1 FROM restrictions WHERE person=p.id AND reinstated_at IS NULL)
`

export function assertPaymentMode(store: Store, mode: Enabled) {
  if (!mode || mode === 'off') return
  const other = store.one(
    'SELECT 1 FROM (SELECT mode FROM payments UNION ALL SELECT mode FROM payout_accounts) WHERE mode<>? LIMIT 1',
    mode === true ? 'test' : mode,
  )
  check(!other, 'Choose separate databases for test payments and real payments.', 409, 'PAYMENT_MODE')
}

function binding(store: Store, id: string) {
  return store.one<Binding>('SELECT a.* ' + currentCreators + ' AND a.person=?', id)
}

export function payoutLinked(store: Store, id: string, mode?: Enabled) {
  const row = binding(store, id)
  return Boolean(row && (mode === undefined || row.mode === mode || (mode === true && row.mode === 'test')))
}

export function disconnectPayout(store: Store, id: string) {
  store.run('DELETE FROM payout_accounts WHERE person=?', id)
}

/** Operator reports and member views must agree when another receipt can no longer be expected. */
export const finalFeeException = `payments.status='refunded' OR EXISTS
  (SELECT 1 FROM payment_resolutions r WHERE r.reference=payments.reference AND r.revision=payments.revision
   AND ((r.reason='loss' AND payments.status='disputed') OR (r.reason='partial' AND payments.status='partially_refunded')))`

const unresolved = `status NOT IN ('expired','cancelled','settled') AND NOT (${finalFeeException})`

export function attention(store: Store) {
  const rows = store.all<Payment>(`SELECT * FROM payments WHERE ${unresolved} ORDER BY updated_at`)
  return rows
    .filter((row) => {
      if (row.status !== 'open' || Date.parse(row.created_at) + 3_600_000 <= Date.now()) return true
      const destination = binding(store, row.maker)
      return (
        destination?.account !== row.account ||
        destination.product !== row.product ||
        isBlocked(store, row.payer, row.maker) ||
        !member(store, row.payer)
      )
    })
    .map(({ reference, status, mode, updated_at }) => ({ reference, status, mode, updated_at }))
}

function approved(store: Store, id: string, mode: Mode, account: string) {
  assertPaymentMode(store, mode)
  const creator = store.one<{ id: string }>('SELECT k.id ' + currentCreators + ' AND p.id=?', id)
  check(creator, 'Use a published creator with an approved profile check.')
  const conflict = store.one(
    `SELECT 1 FROM payout_accounts WHERE person=? OR account=?
    UNION ALL SELECT 1 FROM payments WHERE maker<>? AND account=?`,
    id,
    account,
    id,
    account,
  )
  check(!conflict, 'The member or account is already linked. Check existing payment records.')
  return creator.id
}

export async function linkPayout(
  store: Store,
  gateway: CheckoutGateway,
  id: string,
  account: string,
  product: string,
) {
  check(
    /^acc_[a-zA-Z0-9]{8,14}$/.test(account) && /^acc_prd_[a-zA-Z0-9]{8,20}$/.test(product),
    'Supply the provider account and Route product IDs.',
  )
  const checkId = approved(store, id, gateway.mode, account)
  const active = await gateway.active(account, product)
  check(active, 'The linked Route product must be active before accepting fees.')
  store.transaction(() => {
    check(approved(store, id, gateway.mode, account) === checkId, 'Profile check changed during activation.')
    store.run(
      'INSERT INTO payout_accounts(person,mode,account,product,linked_at) VALUES(?,?,?,?,?)',
      id,
      gateway.mode,
      account,
      product,
      now(),
    )
  })
}

export function assertReceiptAllowed(store: Store, id: string) {
  check(
    !store.one(
      "SELECT 1 FROM payments WHERE collab=? AND status NOT IN ('expired','cancelled','settled')",
      id,
    ),
    'Check the hosted payment before confirming the fee.',
    409,
    'PAYMENT_PENDING',
  )
}

export function assertPaymentsClosable(store: Store, id: string) {
  check(
    !store.one(`SELECT 1 FROM payments WHERE (maker=? OR payer=?) AND ${unresolved}`, id, id),
    'Resolve outstanding payments before closing your account.',
    409,
    'PAYMENT_PENDING',
  )
}

function eligible(c: RecordState, actor: string) {
  return (
    actor !== c.makerId &&
    (c.makerId === c.senderId || c.makerId === c.recipientId) &&
    c.stage === 'completed' &&
    !c.cashReceived &&
    !c.cancelBy &&
    (c.terms.mode === 'paid' || c.terms.mode === 'mixed') &&
    c.terms.currency === 'INR' &&
    minorUnits(c.terms.fee) >= 100
  )
}

function resumable(c: RecordState, actor: string, target: Binding, row?: Payment) {
  return (
    !row ||
    (row.status === 'open' &&
      row.mode === target.mode &&
      row.maker === c.makerId &&
      row.payer === actor &&
      row.amount === minorUnits(c.terms.fee) &&
      row.account === target.account &&
      row.product === target.product)
  )
}

function member(store: Store, id: string) {
  return Boolean(
    store.one(
      `SELECT 1 FROM people WHERE id=? AND demo=0
    AND NOT EXISTS(SELECT 1 FROM closed_members WHERE person=?)`,
      id,
      id,
    ),
  )
}

export function authorize(store: Store, actor: string, id: string, version: number, mode: Mode) {
  const c = getRecord(store, id, actor)
  const target = binding(store, c.makerId)
  check(c.version === version, 'Review the latest version of this agreement.', 409, 'CONFLICT')
  check(
    eligible(c, actor) &&
      member(store, actor) &&
      target?.mode === mode &&
      !isBlocked(store, actor, c.makerId),
    'Hosted checkout is unavailable for this agreement.',
    403,
    'CHECKOUT_UNAVAILABLE',
  )
  const current = store.one<Payment>('SELECT * FROM payments WHERE collab=?', id)
  check(
    resumable(c, actor, target, current),
    'A payment has already been started. Refresh its status.',
    409,
    'PAYMENT_EXISTS',
  )
  return { current, target, amount: minorUnits(c.terms.fee) }
}

export function participantPayment(store: Store, actor: string, id: string, mode: Mode) {
  const payment = store.one<Payment>(
    'SELECT * FROM payments WHERE collab=? AND mode=? AND (payer=? OR maker=?)',
    id,
    mode,
    actor,
    actor,
  )
  missing(payment, 'Payment')
  check(
    !isBlocked(store, payment.payer, payment.maker),
    'Contact is paused. Ask support for payment updates.',
    403,
    'BLOCKED',
  )
  return payment
}

/** Only return public state. Provider IDs, routes and checkout URLs never enter a snapshot. */
export function paymentSummary(store: Store, collabs: Collab[], actor: string, enabled: Enabled): Collab[] {
  if (!collabs.length) return []
  const mode = enabled === true ? 'test' : enabled
  const records = store.all<Payment & { holds: number }>(
    `SELECT payments.*,(${unresolved}) AS holds
    FROM payments WHERE payer=? OR maker=?`,
    actor,
    actor,
  )
  const payments = new Map(records.map((row) => [row.collab, row]))
  const bindings =
    mode && mode !== 'off' && member(store, actor)
      ? store.all<Binding>(
          `SELECT a.* ${currentCreators} AND a.mode=? AND a.person IN (
      SELECT sender FROM collabs WHERE recipient=? UNION SELECT recipient FROM collabs WHERE sender=?)`,
          mode,
          actor,
          actor,
        )
      : []
  const accounts = new Map(bindings.map((row) => [row.person, row]))
  return collabs
    .filter((c) => c.recipientId === actor || c.senderId === actor)
    .map((c) => {
      const row = payments.get(c.id)
      const account = accounts.get(c.makerId)
      const canCheckout = Boolean(
        !c.blocked && account && eligible(c, actor) && resumable(c, actor, account, row),
      )
      const payment = row
        ? {
            status: row.status,
            reference: row.reference,
            updatedAt: row.updated_at,
            mode: row.mode,
            ...(!row.holds && ['partially_refunded', 'disputed'].includes(row.status) && { resolved: true }),
            ...(row.refunded > 0 && { refundedFee: row.refunded / 100 }),
          }
        : undefined
      return { ...c, canCheckout, payment }
    })
}
