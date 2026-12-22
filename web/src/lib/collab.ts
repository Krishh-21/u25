import type { Collab } from '../../../shared/contracts.ts'
import { feeOver, paymentOpen } from './checkout.ts'
import { hasCash, hasPerk, indiaToday } from './format.ts'

export type Bucket = 'you' | 'going' | 'waiting' | 'past'

/** One member's view of a collaboration: who is who, whose move it is, and what they may do. */
export function perspective(c: Collab, meId: string) {
  const isMaker = c.makerId === meId
  const otherId = c.senderId === meId ? c.recipientId : c.senderId
  const payerId = c.makerId === c.senderId ? c.recipientId : c.senderId
  const { mode } = c.terms
  const gift = mode === 'gift'
  const live = !c.blocked
  const working = live && (c.stage === 'active' || c.stage === 'submitted')
  const agreed = working || (live && c.stage === 'completed')
  const steady = working && !c.cancelBy
  const deciding = live && c.stage === 'pending' && c.proposerId !== meId
  const expired = c.stage === 'pending' && c.terms.due < indiaToday()
  const can = {
    accept: deciding && !expired,
    decline: deciding,
    counter: deciding,
    withdraw: live && c.stage === 'pending' && c.proposerId === meId,
    message: agreed,
    submit: steady && c.stage === 'active' && isMaker && !gift,
    complete: steady && c.stage === 'submitted' && !isMaker,
    revise: steady && c.stage === 'submitted' && !isMaker && c.revisionsUsed < c.terms.revisions,
    cash: agreed && isMaker && hasCash(mode) && !c.cashReceived && !paymentOpen(c.payment),
    perk: agreed && isMaker && hasPerk(mode) && !c.perkReceived,
    cancelRequest: steady,
    cancelAnswer: working && !!c.cancelBy && c.cancelBy !== meId,
    review: live && c.stage === 'completed' && !c.history.some(h => h.action === 'review' && h.actorId === meId),
  }
  let bucket: Bucket = 'past'
  if (live && c.stage === 'pending') bucket = deciding ? 'you' : 'waiting'
  else if (working) bucket = can.cancelAnswer || can.complete ? 'you' : 'going'
  /** Rewards still expected, and not yet acknowledged by the maker. */
  const owed = {
    cash: agreed && hasCash(mode) && !c.cashReceived && !feeOver(c.payment),
    perk: agreed && hasPerk(mode) && !c.perkReceived,
  }
  return { isMaker, otherId, payerId, gift, expired, can, bucket, owed }
}
export type Perspective = ReturnType<typeof perspective>

/** A short state for lists, written from the reader's side. */
export function statusLine(c: Collab, p: Perspective, other: string) {
  if (c.closedByOperator) return 'Closed by support after review'
  if (c.blocked) return 'Read-only'
  if (p.can.cancelAnswer) return `${other} asked to cancel`
  if (c.cancelBy) return `Waiting on ${other} to agree to cancel`
  switch (c.stage) {
    case 'pending':
      if (p.expired) return 'Due date has passed'
      return p.can.decline ? 'Waiting for your answer' : `Waiting on ${other}`
    case 'active':
      if (p.gift) return p.isMaker ? 'Accepted, on its way to you' : `Accepted, yours to send`
      return p.isMaker ? 'Your work is next' : `${other} is making it`
    case 'submitted': return p.isMaker ? `${other} is reviewing your work` : 'Ready for your review'
    case 'completed':
      if (p.owed.cash) return 'Done, payment not confirmed'
      if (p.owed.perk) return 'Done, perk not confirmed'
      return 'Done'
    case 'declined': return 'Declined'
    case 'withdrawn': return 'Withdrawn'
    case 'cancelled': return 'Cancelled together'
  }
}
