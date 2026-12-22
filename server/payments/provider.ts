import { createHash } from 'node:crypto'
import { z } from 'zod'
import { validUrl } from './ledger.ts'
import type { Intent, Observation } from './types.ts'

export type Read = (path: string) => Promise<unknown>
export const linkId = z.string().regex(/^plink_[a-zA-Z0-9]{1,40}$/)
export const paymentId = z.string().regex(/^pay_[a-zA-Z0-9]{1,40}$/)
export const disputeId = z.string().regex(/^disp_[a-zA-Z0-9]{1,40}$/)
const orderId = z.string().regex(/^order_[a-zA-Z0-9]{1,40}$/)
const transferId = z.string().regex(/^trf_[a-zA-Z0-9]{1,40}$/)
const money = z.number().int().nonnegative()
const review = { status: 'review' } as const
const linkSchema = z.object({
  id: linkId,
  reference_id: z.string(),
  currency: z.literal('INR'),
  amount: money,
  amount_paid: money,
  status: z.string(),
  accept_partial: z.literal(false),
  notes: z.object({ featfolk_route: z.string() }),
  short_url: z.string().nullish(),
  order_id: z.union([orderId, z.literal('')]).nullish(),
  payments: z.array(z.object({ payment_id: paymentId, status: z.string(), amount: money })).nullish(),
})

const paymentSchema = z.object({
  id: paymentId,
  order_id: orderId,
  currency: z.literal('INR'),
  amount: money,
  amount_refunded: money,
  captured: z.boolean(),
  status: z.string(),
})

const transfersSchema = z.object({
  count: z.number().int(),
  items: z.array(
    z.object({
      id: transferId,
      source: z.union([paymentId, orderId]),
      recipient: z.string(),
      amount: money,
      currency: z.literal('INR'),
      amount_reversed: money,
      status: z.string(),
      settlement_status: z.string().nullish(),
    }),
  ),
})

/** Bind recovered links to the intended route without putting the linked account in public notes. */
export function stamp(input: Intent) {
  return createHash('sha256').update([input.reference, input.account, input.amount].join('|')).digest('hex')
}

const orderSchema = z.object({
  id: orderId,
  amount: money,
  currency: z.literal('INR'),
  transfers: transfersSchema,
})

async function transfer(read: Read, input: Intent, id: string, order: string): Promise<Observation> {
  const parsed = transfersSchema.safeParse(await read('/v1/payments/' + id + '/transfers'))
  if (!parsed.success) return review
  let list = parsed.data
  if (list.count === 0 && list.items.length === 0) {
    // Route via a link can attach the transfer directly to the order.
    const result = orderSchema.safeParse(await read('/v1/orders/' + order + '?expand[]=transfers'))
    if (!result.success || result.data.id !== order || result.data.amount !== input.amount) return review
    list = result.data.transfers
  }
  if (list.count !== list.items.length || list.count > 1) return review
  const item = list.items[0]
  if (!item) return { status: 'captured' }
  if (
    (item.source !== id && item.source !== order) ||
    item.amount !== input.amount ||
    item.recipient !== input.account ||
    item.amount_reversed !== 0
  )
    return review
  if (item.status === 'pending' || item.status === 'created' || item.status === 'processing')
    return { status: 'captured', transferId: item.id }
  if (item.status !== 'processed') return review
  return { status: item.settlement_status === 'settled' ? 'settled' : 'transferred', transferId: item.id }
}

const refundsSchema = z.object({
  count: z.number().int(),
  items: z.array(
    z.object({
      id: z.string().regex(/^rfnd_[a-zA-Z0-9]{1,40}$/),
      payment_id: paymentId,
      amount: money,
      currency: z.literal('INR'),
      status: z.enum(['pending', 'processed', 'failed']),
    }),
  ),
})

async function refundsMatch(read: Read, id: string, expected: number) {
  const seen = new Set<string>()
  let total = 0
  // Do not let a provider collection consume an unbounded number of requests.
  for (let skip = 0; skip < 1000; skip += 100) {
    const result = refundsSchema.safeParse(
      await read('/v1/payments/' + id + '/refunds?count=100&skip=' + skip),
    )
    if (!result.success || result.data.items.length !== result.data.count) return false
    for (const refund of result.data.items) {
      if (refund.payment_id !== id || seen.has(refund.id) || refund.status === 'pending') return false
      seen.add(refund.id)
      if (refund.status === 'processed') total += refund.amount
    }
    if (result.data.count < 100) return total === expected
  }
  return false
}

async function capture(read: Read, input: Intent, order: string, id: string): Promise<Observation> {
  const result = paymentSchema.safeParse(await read('/v1/payments/' + id))
  if (!result.success) return review
  const p = result.data
  if (p.id !== id || p.order_id !== order || p.amount !== input.amount || p.amount_refunded > p.amount)
    return review
  if (p.status === 'authorized' && !p.captured && !p.amount_refunded) return { status: 'processing' }
  if (!p.captured || (p.status !== 'captured' && p.status !== 'refunded')) return review
  if ((input.auditRefunds || p.amount_refunded) && !(await refundsMatch(read, id, p.amount_refunded)))
    return review
  if (p.amount_refunded)
    return {
      status: p.amount_refunded === p.amount ? 'refunded' : 'partially_refunded',
      refunded: p.amount_refunded,
    }
  if (p.status === 'refunded') return review
  return transfer(read, input, id, order)
}

/** A link marked paid alone never establishes capture, destination or settlement. */
export async function observe(read: Read, input: Intent, value: unknown): Promise<Observation> {
  const parsed = linkSchema.safeParse(value)
  if (!parsed.success) return review
  const link = parsed.data
  if (
    link.reference_id !== input.reference ||
    link.amount !== input.amount ||
    link.notes.featfolk_route !== stamp(input) ||
    (input.linkId && input.linkId !== link.id)
  )
    return review
  const ids = { linkId: link.id, orderId: link.order_id || undefined }
  const attempts = link.payments?.filter((p) => p.status !== 'failed') ?? []
  if (link.amount_paid === 0 && !attempts.length) {
    if (link.status === 'created' && validUrl(link.short_url ?? undefined))
      return { ...ids, status: 'open', url: link.short_url! }
    if (link.status === 'expired' || link.status === 'cancelled') return { ...ids, status: link.status }
  }
  if (link.status !== 'paid' || link.amount_paid !== input.amount) return review
  if (!attempts.length || !link.order_id) return { ...ids, status: 'processing' }
  if (attempts.length !== 1 || attempts[0].amount !== input.amount) return review
  const id = attempts[0].payment_id
  return { ...ids, paymentId: id, ...(await capture(read, input, link.order_id, id)) }
}
