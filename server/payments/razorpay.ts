import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { unavailable } from './ledger.ts'
import { disputeId, linkId, observe, paymentId, stamp } from './provider.ts'
import type { CheckoutGateway, Mode } from './types.ts'

export type RazorpaySettings = {
  keyId: string
  keySecret: string
  webhookSecret: string
  mode: Mode
  returnOrigin?: string
}

const collection = z.object({
  payment_links: z.array(z.object({ id: linkId, reference_id: z.string().nullish() })),
})
const productDetails = z.object({
  id: z.string(),
  account_id: z.string(),
  activation_status: z.string(),
  product_name: z.string(),
})
const disputeDetails = z.object({
  id: disputeId,
  payment_id: paymentId,
  status: z.string(),
  amount_deducted: z.number().int().nullish(),
})

export function razorpay(config: RazorpaySettings): CheckoutGateway {
  if (!config.keyId.startsWith('rzp_' + config.mode + '_') || !config.keySecret || !config.webhookSecret) {
    throw new Error('Check the payment mode and provider settings.')
  }
  const { returnOrigin } = config
  if (
    returnOrigin !== undefined &&
    (!returnOrigin.startsWith('https://') ||
      !URL.canParse(returnOrigin) ||
      new URL(returnOrigin).origin !== returnOrigin)
  ) {
    throw new Error('The payment return origin must be a canonical HTTPS origin.')
  }
  const auth = 'Basic ' + Buffer.from(config.keyId + ':' + config.keySecret).toString('base64')
  async function request(path: string, body?: object): Promise<unknown> {
    try {
      const result = await fetch('https://api.razorpay.com' + path, {
        method: body ? 'POST' : 'GET',
        body: body ? JSON.stringify(body) : undefined,
        headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
        redirect: 'error',
      })
      if (!result.ok) {
        await result.body?.cancel()
        return unavailable()
      }
      return await result.json()
    } catch {
      // Never surface errors, provider bodies or headers to member screens or operator logs.
      return unavailable()
    }
  }

  async function links(key: 'payment_id' | 'reference_id', value: string) {
    const result = collection.safeParse(
      await request('/v1/payment_links?' + key + '=' + encodeURIComponent(value)),
    )
    if (!result.success) return unavailable()
    return result.data.payment_links
  }

  return {
    mode: config.mode,
    async active(account, product) {
      if (!/^acc_[a-zA-Z0-9]{8,14}$/.test(account) || !/^acc_prd_[a-zA-Z0-9]{8,20}$/.test(product))
        return unavailable()
      const result = productDetails.safeParse(
        await request('/v2/accounts/' + account + '/products/' + product),
      )
      return (
        result.success &&
        result.data.account_id === account &&
        result.data.id === product &&
        result.data.product_name === 'route' &&
        result.data.activation_status === 'activated'
      )
    },
    async create(input) {
      const amount = input.amount
      const result = await request('/v1/payment_links', {
        amount,
        currency: 'INR',
        reference_id: input.reference,
        ...(returnOrigin
          ? {
              callback_url: returnOrigin + '/api/v1/payments/return/' + encodeURIComponent(input.reference),
              callback_method: 'get',
            }
          : {}),
        accept_partial: false,
        description: 'Featfolk collaboration fee',
        notes: { featfolk_route: stamp(input) },
        expire_by: Math.floor(Date.now() / 1000) + 3600,
        notify: { sms: false, email: false },
        reminder_enable: false,
        options: { order: { transfers: [{ account: input.account, amount, currency: 'INR' }] } },
      })
      return observe(request, input, result)
    },
    async inspect(input) {
      let id = input.linkId
      if (!id) {
        const found = await links('reference_id', input.reference)
        if (!found.length) return null
        if (found.length !== 1 || found[0].reference_id !== input.reference) return { status: 'review' }
        id = found[0].id
      }
      if (!linkId.safeParse(id).success) return unavailable()
      const data = await request('/v1/payment_links/' + id)
      return observe(request, { ...input, linkId: id }, data)
    },
    async cancel(input) {
      if (!linkId.safeParse(input.linkId).success) return unavailable()
      const data = await request('/v1/payment_links/' + input.linkId + '/cancel', {})
      return observe(request, input, data)
    },
    verify(raw, signature) {
      if (!/^[0-9a-f]{64}$/i.test(signature)) return false
      const expected = createHmac('sha256', config.webhookSecret).update(raw).digest()
      return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
    },
    async referenceFor(id) {
      const found = await links('payment_id', paymentId.parse(id))
      return found.length === 1 ? (found[0].reference_id ?? undefined) : undefined
    },
    async cleared(id, payment) {
      const rec = disputeDetails.safeParse(await request('/v1/disputes/' + disputeId.parse(id)))
      return (
        rec.success &&
        rec.data.id === id &&
        rec.data.payment_id === payment &&
        (rec.data.status === 'won' || (rec.data.status === 'closed' && rec.data.amount_deducted === 0))
      )
    },
    async loss(id, payment) {
      const rec = disputeDetails.safeParse(await request('/v1/disputes/' + disputeId.parse(id)))
      return (
        rec.success &&
        rec.data.id === id &&
        rec.data.payment_id === payment &&
        rec.data.status === 'lost' &&
        (rec.data.amount_deducted ?? 0) > 0
      )
    },
  }
}
