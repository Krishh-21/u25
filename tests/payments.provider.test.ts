import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { razorpay } from '../server/payments/index.ts'
import type { Intent } from '../server/payments/index.ts'

const settings = {
  keyId: 'rzp_test_' + randomBytes(8).toString('hex'),
  keySecret: randomBytes(18).toString('hex'),
  webhookSecret: randomBytes(18).toString('hex'),
  mode: 'test' as const,
}
const intent: Intent = { reference: 'ff_payment1', account: 'acc_TestCreator001', amount: 178890 }
const product = 'acc_prd_TestProduct001'
const linkId = 'plink_TestReceipt001'
const orderId = 'order_TestReceipt001'
const paymentId = 'pay_TestReceipt001'
const transferId = 'trf_TestReceipt001'
const url = 'https://rzp.io/i/opaque'
const endpoint = 'https://api.razorpay.com'
const request = vi.fn<typeof fetch>()
let gateway: ReturnType<typeof razorpay>

const response = (value: unknown) => request.mockResolvedValueOnce(Response.json(value))
const created = {
  id: linkId,
  short_url: url,
  status: 'created',
  amount: intent.amount,
  amount_paid: 0,
  accept_partial: false,
  payments: null,
  currency: 'INR',
  reference_id: intent.reference,
}
const captured = {
  id: paymentId,
  order_id: orderId,
  amount: intent.amount,
  amount_refunded: 0,
  currency: 'INR',
  status: 'captured',
  captured: true,
}
const transfer = {
  id: transferId,
  source: paymentId,
  recipient: intent.account,
  amount: intent.amount,
  amount_reversed: 0,
  currency: 'INR',
  status: 'processed',
  settlement_status: 'settled',
}
const refund = {
  id: 'rfnd_TestRefund001',
  payment_id: paymentId,
  currency: 'INR',
  amount: 1,
  status: 'processed',
}
const paid = {
  ...created,
  status: 'paid',
  order_id: orderId,
  amount_paid: intent.amount,
  payments: [{ payment_id: paymentId, amount: intent.amount, status: 'captured' }],
}

function emulateCreate(changes = {}) {
  request.mockImplementationOnce(async (_url, init) => {
    const args = JSON.parse(String(init?.body))
    return Response.json({ ...created, notes: args.notes, ...changes })
  })
}

async function transport() {
  emulateCreate()
  await gateway.create(intent)
  const data = JSON.parse(String(request.mock.calls[0][1]?.body))
  return { ...paid, notes: data.notes }
}

beforeEach(() => {
  request.mockReset().mockImplementation(() => Promise.reject(new Error('No network')))
  vi.stubGlobal('fetch', request)
  gateway = razorpay(settings)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('sends one full INR Route transfer through a fixed authenticated endpoint with no customer claims', async () => {
  emulateCreate()
  await expect(gateway.create(intent)).resolves.toEqual({ linkId, url, status: 'open' })
  expect(request).toHaveBeenCalledTimes(1)
  const [target, init] = request.mock.calls[0]
  expect(target).toBe(endpoint + '/v1/payment_links')
  expect(init).toMatchObject({ method: 'POST', redirect: 'error', signal: expect.any(AbortSignal) })
  const authorization = new Headers(init?.headers).get('Authorization')
  expect(
    authorization === 'Basic ' + Buffer.from(settings.keyId + ':' + settings.keySecret).toString('base64'),
  ).toBe(true)
  const body = JSON.parse(String(init?.body))
  expect(body).toMatchObject({
    amount: intent.amount,
    currency: 'INR',
    accept_partial: false,
    reference_id: intent.reference,
    notify: { email: false, sms: false },
    reminder_enable: false,
    options: { order: { transfers: [{ account: intent.account, amount: intent.amount, currency: 'INR' }] } },
  })
  expect(body.expire_by).toBeGreaterThan(Date.now() / 1000 + 900)
  expect(body).not.toHaveProperty('customer')
  expect(body).not.toHaveProperty('callback_url')
  expect(body.notes).toEqual({ featfolk_route: expect.any(String) })
  expect(JSON.stringify(body.notes)).not.toContain(intent.account)
})

it('builds a GET return only from the validated server origin and the encoded reference', async () => {
  const reference = 'ff_a/b?x=1'
  const config = { ...settings, returnOrigin: 'https://market.example.test' }
  const hosted = razorpay(config)
  config.returnOrigin = 'https://changed.example.test'
  emulateCreate({ reference_id: reference })
  await hosted.create({ ...intent, reference })
  const body = JSON.parse(String(request.mock.calls[0][1]?.body))
  expect(body).toMatchObject({
    callback_url: 'https://market.example.test/api/v1/payments/return/ff_a%2Fb%3Fx%3D1',
    callback_method: 'get',
  })
  for (const returnOrigin of [
    '',
    'invalid',
    'http://market.example.test',
    'https://user@market.example.test',
    'https://market.example.test/path',
    'https://market.example.test?next=offsite',
    'https://market.example.test/#wrong',
  ]) {
    expect(() => razorpay({ ...settings, returnOrigin })).toThrow(/origin/i)
  }
})

it('only accepts a Route product active on the intended provider account', async () => {
  const productRecord = {
    id: product,
    product_name: 'route',
    activation_status: 'activated',
    account_id: intent.account,
  }
  response(productRecord)
  expect(await gateway.active(intent.account, product)).toBe(true)
  expect(request.mock.calls[0][0]).toBe(endpoint + '/v2/accounts/' + intent.account + '/products/' + product)
  response({ ...productRecord, activation_status: 'needs_clarification' })
  expect(await gateway.active(intent.account, product)).toBe(false)
  response({ ...productRecord, account_id: 'acc_different' })
  expect(await gateway.active(intent.account, product)).toBe(false)
  await expect(gateway.active('../path', product)).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(3)
})

it('rejects off-host redirects, stale destinations and altered link details', async () => {
  for (const changes of [
    { short_url: 'javascript:ignore' },
    { short_url: 'https://rzp.io.spoof.test/test' },
    { amount: 1 },
    { currency: 'USD' },
    { reference_id: 'other' },
    { accept_partial: true },
    { notes: {} },
    { id: 'plink_../other' },
    { status: 'unknown' },
    { status: 'partially_paid' },
    { amount_paid: 1 },
  ]) {
    emulateCreate(changes)
    await expect(gateway.create(intent)).resolves.toMatchObject({ status: 'review' })
  }
  const entity = await transport()
  response(entity)
  expect((await gateway.inspect({ ...intent, account: 'acc_another', linkId }))?.status).toBe('review')
})

it('recovers a dropped response by exact reference then reads the full link, payment and transfer', async () => {
  const entity = await transport()
  response({ payment_links: [{ reference_id: intent.reference, id: linkId }] })
  response(entity)
  response(captured)
  response({ count: 1, items: [transfer] })
  expect(await gateway.inspect(intent)).toEqual({ linkId, orderId, paymentId, transferId, status: 'settled' })
  expect(request.mock.calls.slice(1).map(([path]) => path)).toEqual([
    endpoint + '/v1/payment_links?reference_id=' + intent.reference,
    endpoint + '/v1/payment_links/' + linkId,
    endpoint + '/v1/payments/' + paymentId,
    endpoint + '/v1/payments/' + paymentId + '/transfers',
  ])
  response({ payment_links: [] })
  expect(await gateway.inspect(intent)).toBeNull()
  response({ payment_links: [{ id: linkId, reference_id: 'wrong' }] })
  expect((await gateway.inspect(intent))?.status).toBe('review')
  response({ payment_links: [{ id: linkId, reference_id: intent.reference }] })
  expect(await gateway.referenceFor!(paymentId)).toBe(intent.reference)
  expect(request.mock.calls.at(-1)?.[0]).toBe(endpoint + '/v1/payment_links?payment_id=' + paymentId)
})

it('distinguishes settlement from routing, deductions, failed transfers and inconsistent payment facts', async () => {
  const entity = await transport()
  const observe = async (changes: object = {}, tx: object[] | undefined = undefined, override = {}) => {
    response({ ...entity, ...override })
    response({ ...captured, ...changes })
    if (tx) response({ count: tx.length, items: tx })
    if (tx?.length === 0)
      response({ id: orderId, amount: intent.amount, currency: 'INR', transfers: { count: 0, items: [] } })
    return (await gateway.inspect({ ...intent, linkId }))?.status
  }
  expect(await observe({}, [])).toBe('captured')
  expect(await observe({}, [{ ...transfer, status: 'pending' }])).toBe('captured')
  expect(await observe({}, [{ ...transfer, source: orderId }])).toBe('settled')
  expect(await observe({}, [{ ...transfer, settlement_status: 'pending' }])).toBe('transferred')
  for (const changes of [
    { amount_reversed: 1 },
    { recipient: 'acc_other' },
    { currency: 'USD' },
    { amount: 0 },
    { status: 'failed' },
    { source: 'pay_other' },
    { id: 'invalid' },
  ])
    expect(await observe({}, [{ ...transfer, ...changes }])).toBe('review')
  expect(await observe({}, [transfer, transfer])).toBe('review')
  for (const changes of [
    { amount: 1 },
    { currency: 'USD' },
    { order_id: 'order_other' },
    { id: 'pay_other' },
    { amount_refunded: 999999 },
  ])
    expect(await observe(changes)).toBe('review')
  expect(await observe({ captured: false, status: 'authorized' })).toBe('processing')
  response({ ...entity, payments: [] })
  expect(await gateway.inspect({ ...intent, linkId })).toMatchObject({ status: 'processing' })
  response({ ...entity, amount_paid: 0 })
  expect(await gateway.inspect({ ...intent, linkId })).toMatchObject({ status: 'review' })
})

it('recognizes Route transfers attached to an order after checking the exact order and payment', async () => {
  const entity = await transport()
  const inspect = async (source: string, order = orderId) => {
    response(entity)
    response(captured)
    response({ count: 0, items: [] })
    response({
      id: order,
      currency: 'INR',
      amount: intent.amount,
      transfers: { count: 1, items: [{ ...transfer, source }] },
    })
    return gateway.inspect({ ...intent, linkId })
  }
  expect(await inspect(orderId)).toMatchObject({ status: 'settled', transferId })
  expect(request.mock.calls.at(-1)?.[0]).toBe(endpoint + '/v1/orders/' + orderId + '?expand[]=transfers')
  expect(await inspect('order_unrelated')).toMatchObject({ status: 'review' })
  expect(await inspect(orderId, 'order_unrelated')).toMatchObject({ status: 'review' })
})

it('requires uniquely matched, processed refund evidence for partial and full refunds', async () => {
  const entity = await transport()
  const refunded = async (amount: number, items: object[]) => {
    response(entity)
    response({
      ...captured,
      amount_refunded: amount,
      status: amount === intent.amount ? 'refunded' : 'captured',
    })
    response({ count: items.length, items })
    return gateway.inspect({ ...intent, linkId, auditRefunds: true })
  }
  expect(await refunded(1, [refund])).toMatchObject({ status: 'partially_refunded', refunded: 1 })
  expect(request.mock.calls.at(-1)?.[0]).toBe(
    endpoint + '/v1/payments/' + paymentId + '/refunds?count=100&skip=0',
  )
  expect(await refunded(intent.amount, [{ ...refund, amount: intent.amount }])).toMatchObject({
    status: 'refunded',
    refunded: intent.amount,
  })
  expect(await refunded(0, [{ ...refund, status: 'pending' }])).toMatchObject({ status: 'review' })
  expect(await refunded(1, [{ ...refund, payment_id: 'pay_other' }])).toMatchObject({ status: 'review' })
  expect(await refunded(1, [{ ...refund, status: 'failed' }])).toMatchObject({ status: 'review' })
  expect(await refunded(2, [refund, refund])).toMatchObject({ status: 'review' })
  expect(await refunded(1, [{ ...refund, currency: 'USD' }])).toMatchObject({ status: 'review' })
  expect(await refunded(2, [{ ...refund, id: 'rfnd_2' }, refund])).toMatchObject({
    status: 'partially_refunded',
  })
  response(entity)
  response({ ...captured, amount_refunded: 101 })
  response({ count: 100, items: Array.from({ length: 100 }, (_, n) => ({ ...refund, id: 'rfnd_p' + n })) })
  response({ count: 1, items: [refund] })
  expect(await gateway.inspect({ ...intent, linkId })).toMatchObject({
    status: 'partially_refunded',
    refunded: 101,
  })
  expect(request.mock.calls.at(-1)?.[0]).toBe(
    endpoint + '/v1/payments/' + paymentId + '/refunds?count=100&skip=100',
  )
})

it('accepts only provider-confirmed cancellation, expiry or a matching resolved dispute', async () => {
  const { notes } = await transport()
  response({ ...created, status: 'expired', notes })
  expect((await gateway.inspect({ ...intent, linkId }))?.status).toBe('expired')
  response({ ...created, status: 'cancelled', notes })
  expect(await gateway.cancel({ ...intent, linkId })).toMatchObject({ status: 'cancelled' })
  expect(request.mock.calls.at(-1)?.[0]).toBe(endpoint + '/v1/payment_links/' + linkId + '/cancel')
  expect(request.mock.calls.at(-1)?.[1]?.method).toBe('POST')
  const closed = { id: 'disp_case1', payment_id: paymentId, status: 'won' }
  response(closed)
  expect(await gateway.cleared!(closed.id, paymentId)).toBe(true)
  response({ ...closed, status: 'lost' })
  expect(await gateway.cleared!(closed.id, paymentId)).toBe(false)
  response({ ...closed, status: 'closed', amount_deducted: 0 })
  expect(await gateway.cleared!(closed.id, paymentId)).toBe(true)
  response({ ...closed, status: 'closed', amount_deducted: 30 })
  expect(await gateway.cleared!(closed.id, paymentId)).toBe(false)
  response({ ...closed, payment_id: 'pay_other' })
  expect(await gateway.cleared!(closed.id, paymentId)).toBe(false)
  response({ ...closed, status: 'lost', amount_deducted: 1500 })
  expect(await gateway.loss!(closed.id, paymentId)).toBe(true)
  response({ ...closed, status: 'open', amount_deducted: 1500 })
  expect(await gateway.loss!(closed.id, paymentId)).toBe(false)
  response({ ...closed, status: 'lost' })
  expect(await gateway.loss!(closed.id, paymentId)).toBe(false)
})

it('bounds refund reconciliation and avoids inferring a total when more pages could exist', async () => {
  const entity = await transport()
  response(entity)
  response({ ...captured, amount_refunded: 1000 })
  for (let page = 0; page < 10; page++)
    response({
      count: 100,
      items: Array.from({ length: 100 }, (_, n) => ({ ...refund, id: 'rfnd_' + (page * 100 + n) })),
    })
  expect(await gateway.inspect({ ...intent, linkId })).toMatchObject({ status: 'review' })
  expect(request).toHaveBeenCalledTimes(13)
})

it('rejects malformed lookup results and invalid cancellation IDs without a second destination', async () => {
  response({ unrelated: [] })
  await expect(gateway.inspect(intent)).rejects.toMatchObject({ status: 503 })
  response({ payment_links: [] })
  expect(await gateway.referenceFor!(paymentId)).toBeUndefined()
  response({ payment_links: [{ id: linkId, reference_id: null }] })
  expect(await gateway.referenceFor!(paymentId)).toBeUndefined()
  await expect(gateway.cancel(intent)).rejects.toMatchObject({ status: 503 })
  expect(request).toHaveBeenCalledTimes(3)
})

it('checks exact webhook bytes and suppresses provider secrets and customer data in errors', async () => {
  const raw = Buffer.from('{ "event": "payment.captured" }')
  const signature = createHmac('sha256', settings.webhookSecret).update(raw).digest('hex')
  expect(gateway.verify(raw, signature)).toBe(true)
  expect(gateway.verify(Buffer.from(raw.toString().trim().replace(' ', '')), signature)).toBe(false)
  expect(gateway.verify(raw, 'wrong')).toBe(false)
  request.mockResolvedValueOnce(Response.json({ error: 'private details' }, { status: 400 }))
  request.mockResolvedValueOnce(new Response('invalid'))
  request.mockRejectedValueOnce(new Error('transport credentials'))
  for (let i = 0; i < 3; i++)
    await expect(gateway.create(intent)).rejects.toMatchObject({ status: 503, code: 'PAYMENT_UNAVAILABLE' })
  await expect(gateway.inspect({ ...intent, linkId: '../outside' })).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(3)
  expect(() => razorpay({ ...settings, mode: 'live' })).toThrow()
})
