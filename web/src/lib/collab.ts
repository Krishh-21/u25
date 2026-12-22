import type { Collab } from '../../../shared/contracts.ts'
import { feeOver, paymentOpen } from './checkout.ts'
import { hasCash, hasPerk, indiaToday } from './format.ts'
import { inEnglish } from './language.tsx'
import type { Say } from './language.tsx'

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
    // Once theirs can be read, it is too late to write one back.
    review: live && c.stage === 'completed' && !c.history.some(h => h.action === 'review' && (h.actorId === meId || !h.sealed)),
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
export function statusLine(c: Collab, p: Perspective, other: string, t: Say = inEnglish) {
  const them = (text: string) => t(text, { name: other })
  if (c.closedByOperator) return t('Closed by support after review')
  if (c.blocked) return t('Read-only')
  if (p.can.cancelAnswer) return them('{name} asked to cancel')
  if (c.cancelBy) return them('Waiting on {name} to agree to cancel')
  switch (c.stage) {
    case 'pending':
      if (p.expired) return t('Due date has passed')
      return p.can.decline ? t('Waiting for your answer') : them('Waiting on {name}')
    case 'active':
      if (p.gift) return p.isMaker ? t('Accepted, on its way to you') : t('Accepted, yours to send')
      return p.isMaker ? t('Your work is next') : them('{name} is making it')
    case 'submitted': return p.isMaker ? them('{name} is reviewing your work') : t('Ready for your review')
    case 'completed':
      if (p.owed.cash) return t('Done, payment not confirmed')
      if (p.owed.perk) return t('Done, perk not confirmed')
      return t('Done')
    case 'declined': return t('Declined')
    case 'withdrawn': return t('Withdrawn')
    case 'cancelled': return t('Cancelled together')
  }
}
