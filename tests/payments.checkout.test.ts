import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createHmac, randomBytes } from 'node:crypto'
import { now, openStore } from '../server/db/store.ts'
import { statistics } from '../server/db/moderation.ts'
import { addRecord, inbox } from '../server/market/history.ts'
import { blankProfile, createPerson } from '../server/people/profiles.ts'
import { packTerms } from '../server/terms.ts'
import type { Terms } from '../shared/contracts.ts'
import {
  assertPaymentMode,
  assertPaymentsClosable,
  assertReceiptAllowed,
  checkout,
  disconnectPayout,
  paymentCommand,
  paymentSummary,
  payoutLinked,
  razorpay,
  refreshPayment,
  webhook,
} from '../server/payments/index.ts'
import type { CheckoutGateway, Observation } from '../server/payments/index.ts'

const account = 'acc_TestCreator001'
const product = 'acc_prd_TestProduct001'
const route = { account, product }
const project = 'project_1'
const linkId = 'plink_TestReceipt001'
const url = 'https://rzp.io/i/isolated'
const open: Observation = { status: 'open', linkId, url }
const paid: Observation = {
  status: 'settled',
  linkId,
  orderId: 'order_TestReceipt001',
  paymentId: 'pay_TestReceipt001',
  transferId: 'trf_TestReceipt001',
}
const terms: Terms = {
  currency: 'INR',
  mode: 'paid',
  fee: 2300.25,
  perk: '',
  payment: 'on completion',
  work: 'one deliverable',
  rights: '30 days',
  credit: '',
  due: '2030-01-01',
  revisions: 0,
  posting: false,
}

function fixture() {
  const store = openStore(':memory:', false)
  const addMember = (name: string, role: 'brand' | 'creator') =>
    createPerson(
      store,
      role,
      { ...blankProfile(name), published: true, links: ['https://example.test/profile'] },
      { email: name + '@example.test', password: 'disabled' },
    )
  const maker = addMember('maker', 'creator')
  const payer = addMember('payer', 'brand')
  const outside = addMember('peer', 'creator')
  store.run(
    "INSERT INTO profile_checks(id,person,status,name,url,created_at,decided_at) VALUES('check1',?,'approved','maker','https://example.test/profile',?,?)",
    maker,
    now(),
    now(),
  )
  const details = {
    id: project,
    senderId: maker,
    recipientId: payer,
    makerId: maker,
    proposerId: maker,
    briefId: null,
    title: 'A commission',
    terms,
    stage: 'completed' as const,
    version: 2,
    cashReceived: false,
    perkReceived: false,
    revisionsUsed: 0,
    cancelBy: null,
    updatedAt: now(),
  }
  addRecord(store, details, 'Ready')
  const gateway = {
    mode: 'test' as const,
    active: vi.fn<CheckoutGateway['active']>().mockResolvedValue(true),
    create: vi.fn<CheckoutGateway['create']>().mockResolvedValue(open),
    inspect: vi.fn<CheckoutGateway['inspect']>().mockResolvedValue(open),
    cancel: vi.fn<CheckoutGateway['cancel']>().mockResolvedValue({ status: 'cancelled', linkId }),
    verify: vi.fn<CheckoutGateway['verify']>().mockReturnValue(true),
  } satisfies CheckoutGateway
  const command = (...args: string[]) => paymentCommand(store, args, gateway)
  const bind = () => command('link', maker, account, product)
  const start = (actor = payer, version = 2) => checkout(store, gateway, actor, project, version)
  const refresh = (actor = maker) => refreshPayment(store, gateway, actor, project)
  const snapshot = (actor = payer) => paymentSummary(store, inbox(store, actor, new Set()), actor, 'test')[0]
  return { store, gateway, maker, payer, outside, command, bind, start, refresh, snapshot }
}
let ctx: ReturnType<typeof fixture>
beforeEach(() => {
  ctx = fixture()
})
afterEach(() => {
  ctx.store.close()
})

it('rechecks stored amount and destination before offering to resume an existing link', async () => {
  const { bind, start, snapshot, store, gateway } = ctx
  await bind()
  await start()
  store.run('UPDATE payments SET amount=amount+1')
  expect(snapshot().canCheckout).toBe(false)
  await expect(start()).rejects.toThrow()
  expect(gateway.inspect).not.toHaveBeenCalled()
})

it('quarantines a provider link ID reused on another agreement and blocks releases with missing facts', async () => {
  const { bind, start, gateway, store, maker, payer } = ctx
  await bind()
  await start()
  store.run(
    "INSERT INTO collabs SELECT 'project_2',sender,recipient,brief,title,version,updated_at,stage,payload FROM collabs",
  )
  await expect(checkout(store, gateway, payer, 'project_2', 2)).rejects.toThrow()
  expect(store.one("SELECT status FROM payments WHERE collab='project_2'")).toEqual({ status: 'review' })
  expect(() => assertPaymentsClosable(store, maker)).toThrow()
  for (const value of [
    { status: 'open', url },
    { status: 'captured', linkId },
    { ...paid, transferId: undefined },
    { ...paid, refunded: -1 },
  ] as Observation[]) {
    gateway.inspect.mockResolvedValueOnce(value)
    await ctx.refresh()
    expect(ctx.snapshot().payment?.status).toBe('review')
  }
})

it('never releases a known partial refund as a fully settled fee after a provider mismatch', async () => {
  const { bind, start, gateway, refresh, command, snapshot } = ctx
  await bind()
  await start()
  gateway.inspect.mockResolvedValueOnce({ ...paid, status: 'partially_refunded', refunded: 10 })
  await refresh()
  gateway.inspect.mockResolvedValueOnce({ status: 'review' })
  await refresh()
  gateway.inspect.mockResolvedValueOnce(paid)
  await command('verify', snapshot().payment!.reference)
  expect(snapshot().payment?.status).toBe('review')
})

it('connects the real payment adapter to an isolated order and a signed webhook with mocked transport', async () => {
  const { store, maker, payer, snapshot } = ctx
  const secret = randomBytes(32).toString('hex')
  const gateway = razorpay({
    mode: 'test',
    keyId: 'rzp_test_' + randomBytes(10).toString('hex'),
    keySecret: randomBytes(16).toString('hex'),
    webhookSecret: secret,
  })
  const active = { product_name: 'route', account_id: account, activation_status: 'activated', id: product }
  const fn = vi.fn<typeof fetch>().mockImplementation(() => Promise.reject(new Error('network disabled')))
  vi.stubGlobal('fetch', fn)
  try {
    const response = (value: object) => fn.mockResolvedValueOnce(Response.json(value))
    response(active)
    await paymentCommand(store, ['link', maker, account, product], gateway)
    response(active)
    const link = { id: linkId, amount: 230025, currency: 'INR', accept_partial: false }
    fn.mockImplementationOnce(async (_path, options) => {
      const body = JSON.parse(String(options?.body))
      return Response.json({
        ...link,
        reference_id: body.reference_id,
        notes: body.notes,
        amount_paid: 0,
        status: 'created',
        short_url: url,
      })
    })
    expect(await checkout(store, gateway, payer, project, 2)).toEqual({ url })
    const { reference_id, notes } = JSON.parse(String(fn.mock.calls[2][1]?.body))
    const captured = { amount: link.amount, payment_id: paid.paymentId, status: 'captured' }
    response({
      ...link,
      reference_id,
      notes,
      order_id: paid.orderId,
      payments: [captured],
      amount_paid: link.amount,
      status: 'paid',
    })
    response({
      id: paid.paymentId,
      order_id: paid.orderId,
      currency: 'INR',
      status: 'captured',
      captured: true,
      amount_refunded: 0,
      amount: link.amount,
    })
    response({
      count: 1,
      items: [
        {
          id: paid.transferId,
          source: paid.orderId,
          currency: 'INR',
          amount: link.amount,
          amount_reversed: 0,
          recipient: account,
          status: 'processed',
          settlement_status: 'settled',
        },
      ],
    })
    const raw = Buffer.from(
      JSON.stringify({
        event: 'payment_link.paid',
        payload: {
          payment_link: { entity: { reference_id, id: linkId, order_id: paid.orderId } },
          payment: { entity: { id: paid.paymentId, order_id: paid.orderId } },
          order: { entity: { id: paid.orderId!.slice(6) } },
        },
      }),
    )
    const signature = createHmac('sha256', secret).update(raw).digest('hex')
    await webhook(store, gateway, raw, signature, 'evt_confirmed')
    expect(snapshot(maker).payment).toMatchObject({
      status: 'settled',
      mode: 'test',
      reference: reference_id,
    })
    expect(snapshot(payer).canCheckout).toBe(false)
    expect(JSON.stringify(snapshot(maker))).not.toContain(account)
    expect(fn).toHaveBeenCalledTimes(6)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('preserves payment history when checkout is turned off and excludes accounts with suspended contact', async () => {
  const { bind, store, start, refresh, payer, maker } = ctx
  await bind()
  const list = () => inbox(store, payer, new Set())
  expect(paymentSummary(store, [], payer, 'off')).toEqual([])
  expect(paymentSummary(store, list(), payer, true)[0].canCheckout).toBe(true)
  expect(payoutLinked(store, maker, true)).toBe(true)
  expect(() => assertPaymentMode(store, true)).not.toThrow()
  expect(() => assertPaymentMode(store, 'off')).not.toThrow()
  await start()
  expect(paymentSummary(store, list(), payer, 'off')[0]).toMatchObject({
    canCheckout: false,
    payment: { status: 'open', mode: 'test' },
  })
  store.run('INSERT INTO blocks SELECT sender,recipient FROM collabs')
  await expect(refresh()).rejects.toMatchObject({ status: 403 })
})

it('requires operator-approved creator and active product, rechecks on link changes and keeps a single mode', async () => {
  const { store, maker, gateway, bind, command, payer, snapshot } = ctx
  expect(snapshot().canCheckout).toBeFalsy()
  expect(payoutLinked(store, maker)).toBe(false)
  await expect(command('link', payer, account, product)).rejects.toThrow()
  await expect(command('link', maker, 'acc_../bogus', product)).rejects.toThrow()
  await expect(command('link', maker, account, '')).rejects.toThrow()
  expect(gateway.active).not.toHaveBeenCalled()
  gateway.active.mockResolvedValueOnce(false)
  await expect(bind()).rejects.toThrow()
  await bind()
  expect(gateway.active).toHaveBeenCalledWith(route.account, route.product)
  expect(payoutLinked(store, maker, 'test')).toBe(true)
  expect(payoutLinked(store, maker, 'live')).toBe(false)
  expect(snapshot().canCheckout).toBe(true)
  expect(() => assertPaymentMode(store, 'live')).toThrow()
  expect(() => assertPaymentMode(store, 'test')).not.toThrow()
  await expect(bind()).rejects.toThrow()
  await command('unlink', maker)
  expect(snapshot().canCheckout).toBeFalsy()
  await bind()
  disconnectPayout(store, maker)
  expect(payoutLinked(store, maker)).toBe(false)
  store.run("UPDATE profile_checks SET status='revoked'")
  await expect(bind()).rejects.toThrow()
})

it('creates exactly once, reuses a fresh hosted link and publishes only participant status', async () => {
  const { store, gateway, payer, maker, outside, bind, start, refresh, snapshot, command } = ctx
  await bind()
  await expect(start(maker)).rejects.toThrow()
  await expect(start(outside)).rejects.toThrow()
  await expect(start(payer, 1)).rejects.toThrow()
  expect(gateway.create).not.toHaveBeenCalled()
  expect(snapshot(maker).canCheckout).toBeFalsy()
  const results = await Promise.allSettled([start(), start()])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(gateway.create).toHaveBeenCalledTimes(1)
  expect(gateway.create).toHaveBeenCalledWith(
    expect.objectContaining({
      account,
      amount: 230025,
      reference: expect.stringMatching(/^[A-Za-z0-9_-]{1,40}$/),
    }),
  )
  expect(snapshot().payment).toEqual({
    status: 'open',
    reference: expect.any(String),
    updatedAt: expect.any(String),
    mode: 'test',
  })
  expect(snapshot(maker).payment).toEqual(snapshot().payment)
  expect(await start()).toEqual({ url })
  expect(gateway.create).toHaveBeenCalledTimes(1)
  expect(gateway.inspect).toHaveBeenCalledWith(expect.objectContaining({ linkId }))
  expect(JSON.stringify(store.one('SELECT * FROM payments'))).not.toContain(url)
  expect(JSON.stringify(snapshot())).not.toContain(account)
  expect(JSON.stringify(await command('list'))).not.toContain(account)
  expect(paymentSummary(store, [snapshot()], outside, 'test')).toEqual([])
  expect(() => assertReceiptAllowed(store, project)).toThrow()
  expect(() => assertPaymentsClosable(store, maker)).toThrow()
  expect(() => assertPaymentsClosable(store, payer)).toThrow()
  expect(() => assertPaymentsClosable(store, outside)).not.toThrow()
  await expect(refresh(outside)).rejects.toThrow()
  gateway.inspect.mockResolvedValue(paid)
  await refresh()
  expect(snapshot().payment?.status).toBe('settled')
  expect(snapshot().cashReceived).toBe(false)
  expect(snapshot().canCheckout).toBeFalsy()
  await expect(start()).rejects.toThrow()
  expect(() => assertReceiptAllowed(store, project)).not.toThrow()
  expect(() => assertPaymentsClosable(store, maker)).not.toThrow()
})

it.each([
  ['active', "UPDATE collabs SET stage='active'"],
  ['received', "UPDATE collabs SET payload=json_set(payload,'$.cashReceived',1)"],
  ['perk', "UPDATE collabs SET payload=json_set(payload,'$.terms.mode','perks')"],
  ['currency', "UPDATE collabs SET payload=json_set(payload,'$.terms.currency','USD')"],
  ['blocked', 'INSERT INTO blocks SELECT sender,recipient FROM collabs'],
  ['revoked', "UPDATE profile_checks SET status='revoked'"],
  ['closed', "INSERT INTO closed_members SELECT recipient,'then' FROM collabs"],
  ['private', "UPDATE people SET fields=json_set(fields,'$.published',0) WHERE role='creator'"],
  ['invalid minimum', "UPDATE collabs SET payload=json_set(payload,'$.terms.minor',1)"],
])('prevents checkout on %s agreements', async (_, sql) => {
  const { bind, store, start, gateway } = ctx
  await bind()
  store.run(sql)
  await expect(start()).rejects.toThrow()
  expect(gateway.create).not.toHaveBeenCalled()
})

it('keeps the amount in paise and recognises the maker independently of who initiated the work', async () => {
  const { store, start, outside, bind, gateway } = ctx
  await bind()
  store.run(
    "UPDATE collabs SET sender=?,recipient=sender,payload=json_set(payload,'$.terms',json(?))",
    outside,
    JSON.stringify(packTerms({ ...terms, mode: 'mixed', fee: 1.15, perk: 'product' })),
  )
  await expect(start(outside)).resolves.toEqual({ url })
  expect(gateway.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 115 }))
})

it('keeps an ambiguous create recoverable without a second link or leaking provider errors', async () => {
  const { start, bind, refresh, gateway, snapshot } = ctx
  await bind()
  gateway.create.mockRejectedValueOnce(new Error('sensitive upstream body'))
  await expect(start()).rejects.toMatchObject({ status: 503, code: 'PAYMENT_UNAVAILABLE' })
  expect(snapshot().payment?.status).toBe('processing')
  await expect(start()).rejects.toThrow()
  gateway.inspect.mockResolvedValueOnce(null)
  await expect(refresh()).rejects.toThrow()
  await refresh()
  expect(gateway.inspect).toHaveBeenCalledWith(
    expect.objectContaining({ reference: snapshot().payment?.reference }),
  )
  expect(await start()).toEqual({ url })
  expect(gateway.create).toHaveBeenCalledTimes(1)
})

it('rejects unsafe redirects or a different provider link and places the agreement under review', async () => {
  const { start, bind, gateway, snapshot, command, refresh } = ctx
  await bind()
  gateway.create.mockResolvedValueOnce({ ...open, url: 'https://rzp.io@elsewhere.test/blocked' })
  await expect(start()).rejects.toThrow()
  expect(snapshot().payment?.status).toBe('review')
  await refresh()
  expect(snapshot().payment?.status).toBe('review')
  await command('verify', snapshot().payment!.reference)
  expect(snapshot().payment?.status).toBe('open')
  gateway.inspect.mockResolvedValueOnce({ ...open, linkId: 'plink_other' })
  await expect(start()).rejects.toThrow()
  expect(snapshot().payment?.status).toBe('review')
})

it('blocks release of a link if the creator loses eligibility while the provider responds', async () => {
  const { start, bind, gateway, store, maker, command, snapshot } = ctx
  await bind()
  gateway.create.mockImplementationOnce(async () => {
    disconnectPayout(store, maker)
    return open
  })
  await expect(start()).rejects.toThrow()
  expect(await command('attention')).toEqual([
    expect.objectContaining({ reference: snapshot().payment!.reference, status: 'open' }),
  ])
})

it('revalidates the active session before reserving a provider link and before returning it', async () => {
  const { bind, store, gateway, payer, command } = ctx
  await bind()
  const session = vi
    .fn()
    .mockImplementationOnce(() => {})
    .mockImplementationOnce(() => {
      throw new Error('session revoked')
    })
  await expect(checkout(store, gateway, payer, project, 2, session)).rejects.toThrow('session revoked')
  expect(gateway.create).not.toHaveBeenCalled()
  const active = vi.fn()
  await checkout(store, gateway, payer, project, 2, active)
  expect(active).toHaveBeenCalledTimes(3)
  expect(await command('attention')).toEqual([])
  store.run('INSERT INTO blocks SELECT sender,recipient FROM collabs')
  expect(await command('attention')).toHaveLength(1)
})

it('lets an operator cancel an unpaid link, permits external payment and refuses another link', async () => {
  const { store, command, bind, start, snapshot } = ctx
  await bind()
  await start()
  const ref = snapshot().payment!.reference
  await command('cancel', ref)
  expect(snapshot().payment?.status).toBe('cancelled')
  expect(() => assertReceiptAllowed(store, project)).not.toThrow()
  await expect(start()).rejects.toThrow()
  await expect(command('cancel', ref)).rejects.toThrow()
  await expect(command('sync', 'other')).rejects.toThrow()
  await expect(command('invent')).rejects.toThrow()
  await expect(paymentCommand(store, ['link', 'person'])).rejects.toThrow()
})

it('keeps provider capture, transfer and settlement distinct, preserving late refund and reversal facts', async () => {
  const { store, bind, start, gateway, snapshot, refresh } = ctx
  await bind()
  await start()
  for (const status of ['captured', 'transferred', 'settled', 'partially_refunded', 'refunded'] as const) {
    gateway.inspect.mockResolvedValueOnce({ ...paid, status })
    await refresh()
    expect(snapshot().payment?.status).toBe(status)
    await refresh()
    expect(snapshot().payment?.status).toBe(status)
    if (status === 'settled') expect(() => assertReceiptAllowed(store, project)).not.toThrow()
    else expect(() => assertReceiptAllowed(store, project)).toThrow()
  }
  expect(() => assertPaymentsClosable(store, ctx.maker)).not.toThrow()
})

function deliver(event: string, payload: Record<string, unknown>, id = 'evt_1') {
  const raw = Buffer.from(JSON.stringify({ event, payload }))
  return webhook(ctx.store, ctx.gateway, raw, 'test-signature', id)
}

it('authenticates raw webhook bytes first, validates IDs and ignores unrelated signed events', async () => {
  const { store, gateway } = ctx
  gateway.verify.mockReturnValueOnce(false)
  const body = Buffer.from('not-json')
  await expect(webhook(store, gateway, body, 'bad', 'evt_1')).rejects.toMatchObject({ status: 401 })
  expect(gateway.verify).toHaveBeenCalledWith(body, 'bad')
  await expect(webhook(store, gateway, body, 'good', 'evt_1')).rejects.toMatchObject({ status: 400 })
  await expect(deliver('payment.captured', {}, '')).rejects.toThrow()
  await expect(deliver('payment.captured', {})).rejects.toThrow()
  await deliver('unknown.event', {})
  await deliver('payment_link.paid', { payment_link: { entity: { id: 'plink_unknown' } } })
  expect(gateway.inspect).not.toHaveBeenCalled()
})

it('re-fetches provider facts, records a digest without payload data, and deduplicates concurrent and late retries', async () => {
  const { store, gateway, start, bind, snapshot } = ctx
  await bind()
  await start()
  const event = {
    payment_link: {
      entity: { reference_id: snapshot().payment!.reference, id: linkId, customer: 'private' },
    },
  }
  gateway.inspect.mockResolvedValue(paid)
  const payment = () => deliver('payment_link.paid', event)
  await Promise.all([payment(), payment()])
  const calls = gateway.inspect.mock.calls.length
  await payment()
  await deliver('payment_link.paid', event, 'evt_replay')
  expect(gateway.inspect).toHaveBeenCalledTimes(calls)
  expect(snapshot().payment?.status).toBe('settled')
  const events = store.all('SELECT * FROM payment_events')
  expect(events).toHaveLength(1)
  expect(JSON.stringify(events)).not.toContain('private')
  const transfer = { transfer: { entity: { source: paid.orderId, id: paid.transferId } } }
  await expect(deliver('transfer.processed', transfer)).rejects.toThrow()
  await deliver('transfer.processed', transfer, 'evt_2')
  expect(store.all('SELECT * FROM payment_events')).toHaveLength(2)
  const bad = { payment_link: { entity: { id: linkId, reference_id: 'wrong' } } }
  await expect(deliver('payment_link.cancelled', bad, 'evt_3')).rejects.toThrow()
  expect(snapshot().payment?.status).toBe('settled')
})

it('retries transient upstream failures without losing signed events and ignores stale settlement after a refund', async () => {
  const { store, gateway, start, bind, snapshot } = ctx
  await bind()
  await start()
  const event = {
    payment_link: { entity: { id: linkId } },
    payment: { entity: { id: paid.paymentId, order_id: paid.orderId } },
  }
  gateway.inspect.mockRejectedValueOnce(new Error('not reachable'))
  const captured = () => deliver('payment.captured', event)
  await expect(captured()).rejects.toMatchObject({ status: 503 })
  await expect(captured()).rejects.toMatchObject({ status: 503 })
  expect(store.all('SELECT * FROM payment_events')).toHaveLength(0)
  gateway.inspect.mockResolvedValueOnce(paid)
  await captured()
  expect(snapshot().payment?.status).toBe('settled')
  gateway.inspect.mockResolvedValueOnce({ ...paid, status: 'refunded' })
  await deliver('refund.processed', { refund: { entity: { payment_id: paid.paymentId } } }, 'evt_2')
  expect(snapshot().payment?.status).toBe('refunded')
  expect(statistics(store).activity[0].awaitingReceipt).toBe(0)
  gateway.inspect.mockResolvedValueOnce(paid)
  await deliver(
    'transfer.processed',
    { transfer: { entity: { id: paid.transferId, source: paid.paymentId } } },
    'evt_3',
  )
  expect(snapshot().payment?.status).toBe('refunded')
})

it('finds an out-of-order payment by reference and keeps a dispute held until independent provider confirmation', async () => {
  const { store, start, bind, gateway, snapshot, command, refresh } = ctx
  await bind()
  await start()
  const ref = snapshot().payment!.reference
  const locate = vi.fn().mockResolvedValue(ref)
  const clear = vi.fn().mockResolvedValue(false)
  Object.assign(gateway, { referenceFor: locate, cleared: clear })
  gateway.inspect.mockResolvedValue(paid)
  const evt = { dispute: { entity: { id: 'disp_case1', payment_id: paid.paymentId } } }
  await deliver('payment.dispute.created', evt)
  expect(locate).toHaveBeenCalledWith(paid.paymentId)
  expect(snapshot().payment?.status).toBe('disputed')
  expect(() => assertReceiptAllowed(store, project)).toThrow()
  await refresh()
  await command('verify', ref)
  await deliver('payment.dispute.lost', evt, 'evt_2')
  expect(snapshot().payment?.status).toBe('disputed')
  clear.mockResolvedValue(true)
  await deliver('payment.dispute.won', evt, 'evt_3')
  expect(snapshot().payment?.status).toBe('settled')
  clear.mockResolvedValue(false)
  await deliver('payment.dispute.under_review', evt, 'evt_4')
  expect(snapshot().payment?.status).toBe('settled')
})

it('supports an operator recheck for missed dispute outcomes while retaining unresolved cases', async () => {
  const { start, bind, gateway, snapshot, command } = ctx
  await bind()
  await start()
  gateway.inspect.mockResolvedValue(paid)
  const ref = snapshot().payment!.reference
  await command('sync', ref)
  const dispute = (id: string) => ({ dispute: { entity: { id, payment_id: paid.paymentId } } })
  await deliver('payment.dispute.action_required', dispute('disp_1'))
  await deliver('payment.dispute.created', dispute('disp_2'), 'evt_2')
  const clear = vi.fn().mockImplementation(async (id: string) => id === 'disp_1')
  Object.assign(gateway, { cleared: clear })
  await command('verify', ref)
  expect(snapshot().payment?.status).toBe('disputed')
  clear.mockResolvedValue(true)
  await command('verify', ref)
  expect(snapshot().payment?.status).toBe('settled')
})

it('allows an operator to retire a never-issued reservation after a quiet day and an authenticated empty lookup', async () => {
  const { gateway, start, bind, store, command, snapshot } = ctx
  await bind()
  gateway.create.mockRejectedValueOnce(new Error('ambiguous'))
  await expect(start()).rejects.toThrow()
  const ref = snapshot().payment!.reference
  const confirm = () => command('confirm-missing', ref, 'dashboard-checked')
  await expect(confirm()).rejects.toThrow()
  store.run("UPDATE payments SET created_at='2020-01-01T00:00:00.000Z'")
  await expect(command('confirm-missing', ref)).rejects.toThrow()
  await expect(confirm()).rejects.toThrow()
  gateway.active.mockResolvedValueOnce(false)
  await expect(confirm()).rejects.toThrow()
  gateway.inspect.mockRejectedValueOnce(new Error('private provider issue')).mockResolvedValueOnce(null)
  await expect(confirm()).rejects.toThrow()
  await confirm()
  expect(snapshot().payment?.status).toBe('cancelled')
  expect(() => assertReceiptAllowed(store, project)).not.toThrow()
  expect(gateway.create).toHaveBeenCalledTimes(1)
  await expect(start()).rejects.toThrow()
  await expect(confirm()).rejects.toThrow()
})

it.each(['expired', 'cancelled'] as const)(
  'reopens review after a %s link receives conflicting payment evidence',
  async (status) => {
    const { store, bind, start, gateway, snapshot, refresh, payer } = ctx
    await bind()
    await start()
    gateway.inspect.mockResolvedValueOnce({ status, linkId }).mockResolvedValueOnce(open)
    await refresh()
    await refresh()
    expect(snapshot().payment?.status).toBe(status)
    gateway.inspect.mockResolvedValueOnce(
      status === 'expired'
        ? { status: 'review' }
        : { status: 'processing', linkId, paymentId: paid.paymentId },
    )
    await refresh()
    expect(snapshot().payment?.status).toBe('review')
    expect(() => assertReceiptAllowed(store, project)).toThrow()
    expect(() => assertPaymentsClosable(store, payer)).toThrow()
  },
)

it('puts a resolved loss back into the operator queue when a new refund is pending', async () => {
  const { store, bind, start, command, gateway, snapshot, refresh, payer } = ctx
  await bind()
  await start()
  gateway.inspect.mockResolvedValue(paid)
  await refresh()
  await deliver('payment.dispute.lost', { dispute: { entity: { id: 'disp_1', payment_id: paid.paymentId } } })
  Object.assign(gateway, { loss: async () => true })
  await command('confirm-outcome', snapshot().payment!.reference, 'dashboard-checked')
  expect(snapshot().payment?.resolved).toBe(true)
  expect(statistics(store).activity[0].awaitingReceipt).toBe(0)
  await deliver(
    'refund.created',
    { refund: { entity: { payment_id: paid.paymentId, id: 'rfnd_pending' } } },
    'evt_refund',
  )
  expect(snapshot().payment?.resolved).toBeFalsy()
  expect(statistics(store).activity[0].awaitingReceipt).toBe(1)
  expect(() => assertPaymentsClosable(store, payer)).toThrow()
  expect(await command('attention')).toHaveLength(1)
})

it('does not permit an unconfirmed terminal fee outcome to be used for account closure', async () => {
  const { store, bind, start, command, snapshot, gateway, refresh, payer } = ctx
  await bind()
  await start()
  const ref = snapshot().payment!.reference
  const confirm = () => command('confirm-outcome', ref, 'dashboard-checked')
  await expect(confirm()).rejects.toThrow()
  gateway.inspect.mockResolvedValue({ ...paid, status: 'partially_refunded', refunded: 10000 })
  await refresh()
  expect(() => assertPaymentsClosable(store, payer)).toThrow()
  await confirm()
  expect(() => assertPaymentsClosable(store, payer)).not.toThrow()
  expect(() => assertReceiptAllowed(store, project)).toThrow()
  expect(snapshot().payment?.status).toBe('partially_refunded')
  expect(snapshot().payment).toMatchObject({ resolved: true, refundedFee: 100 })
  expect(statistics(store).activity[0].awaitingReceipt).toBe(0)
  gateway.inspect.mockResolvedValue({ ...paid, status: 'partially_refunded', refunded: 20000 })
  await refresh()
  expect(snapshot().payment?.resolved).toBeFalsy()
  expect(snapshot().payment?.refundedFee).toBe(200)
  expect(statistics(store).activity[0].awaitingReceipt).toBe(1)
  expect(() => assertPaymentsClosable(store, payer)).toThrow()
})

it('requires independent proof of a final loss and reopens operator review when another dispute arrives', async () => {
  const { store, bind, start, command, snapshot, gateway, refresh, payer } = ctx
  await bind()
  await start()
  gateway.inspect.mockResolvedValue(paid)
  await refresh()
  const ref = snapshot().payment!.reference
  const dispute = (id: string) => ({ dispute: { entity: { id, payment_id: paid.paymentId } } })
  await deliver('payment.dispute.lost', dispute('disp_1'))
  const confirm = () => command('confirm-outcome', ref, 'dashboard-checked')
  await expect(confirm()).rejects.toThrow()
  const loss = vi.fn().mockResolvedValue(false)
  Object.assign(gateway, { loss })
  await expect(confirm()).rejects.toThrow()
  loss.mockResolvedValue(true)
  await confirm()
  expect(() => assertPaymentsClosable(store, payer)).not.toThrow()
  expect(() => assertReceiptAllowed(store, project)).toThrow()
  expect(snapshot().payment?.status).toBe('disputed')
  expect(snapshot().payment?.resolved).toBe(true)
  await deliver('payment.dispute.created', dispute('disp_2'), 'evt_2')
  expect(snapshot().payment?.resolved).toBeFalsy()
  expect(() => assertPaymentsClosable(store, payer)).toThrow()
  expect(await command('attention')).toHaveLength(1)
})

it('holds known disputes before slow provider readback and never loses them on a retry', async () => {
  const { store, bind, start, snapshot, gateway, refresh, command } = ctx
  await bind()
  await start()
  gateway.inspect.mockResolvedValue(paid)
  await refresh()
  const event = { dispute: { entity: { id: 'disp_Frozen', payment_id: paid.paymentId } } }
  let duringRead: string | undefined
  gateway.inspect.mockImplementationOnce(async () => {
    duringRead = snapshot().payment?.status
    throw new Error('temporarily offline')
  })
  await expect(deliver('payment.dispute.created', event)).rejects.toMatchObject({ status: 503 })
  expect(duringRead).toBe('disputed')
  expect(() => assertReceiptAllowed(store, project)).toThrow()
  expect(snapshot().payment?.status).toBe('disputed')
  expect(store.all('SELECT * FROM payment_events')).toHaveLength(0)
  await deliver('payment.dispute.created', event)
  expect(store.all('SELECT * FROM payment_events')).toHaveLength(1)
  expect(snapshot().payment?.status).toBe('disputed')
  gateway.inspect.mockResolvedValueOnce(open)
  await command('verify', snapshot().payment!.reference)
  expect(snapshot().payment?.status).toBe('review')
})

it('flags old links when the creator relinks a different product on the same provider account', async () => {
  const { bind, start, store, snapshot, command } = ctx
  await bind()
  await start()
  store.run("UPDATE payout_accounts SET product='acc_prd_TestProduct002'")
  expect(snapshot().canCheckout).toBe(false)
  expect(await command('attention')).toHaveLength(1)
})

it('holds a confirmed refund notice when payment evidence is lagging and asks for redelivery', async () => {
  const { store, bind, start, snapshot, gateway, refresh } = ctx
  await bind()
  await start()
  gateway.inspect.mockResolvedValue(paid)
  await refresh()
  const event = { refund: { entity: { id: 'rfnd_Pending', payment_id: paid.paymentId } } }
  await expect(deliver('refund.processed', event)).rejects.toMatchObject({ status: 503 })
  expect(snapshot().payment?.status).toBe('review')
  expect(() => assertReceiptAllowed(store, project)).toThrow()
})

it('does not allow a manual receipt over a pending refund even when payment readback is delayed', async () => {
  const { store, bind, start, snapshot, gateway, refresh, command } = ctx
  await bind()
  await start()
  gateway.inspect.mockResolvedValue(paid)
  await refresh()
  await deliver('refund.created', { refund: { entity: { payment_id: paid.paymentId, id: 'rfnd_pending' } } })
  expect(snapshot().payment?.status).toBe('review')
  expect(() => assertReceiptAllowed(store, project)).toThrow()
  await command('verify', snapshot().payment!.reference)
  expect(gateway.inspect).toHaveBeenLastCalledWith(expect.objectContaining({ auditRefunds: true }))
  expect(snapshot().payment?.status).toBe('settled')
})
