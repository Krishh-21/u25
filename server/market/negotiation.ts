import { z } from 'zod'
import type { Decision, HistoryItem, Proposal } from '../../shared/contracts.ts'
import { identifier, now } from '../db/store.ts'
import type { Store } from '../db/store.ts'
import { check, conflict, missing, Problem } from '../errors.ts'
import { indiaToday, termsSchema } from '../terms.ts'
import { oid, person, webLink } from '../people/profiles.ts'
import { getBrief, title } from './briefs.ts'
import { addRecord, getRecord, other, recordChange, reviewIsOpen, stale } from './history.ts'
import type { RecordState } from './history.ts'
import { isBlocked } from './safety.ts'
import { assertReceiptAllowed } from '../payments/access.ts'

const note = z.string().trim().min(1).max(1500)
const proposal = z.strictObject({
  recipientId: oid,
  makerId: oid,
  briefId: oid.optional(),
  title,
  message: note.min(3),
  terms: termsSchema,
})
const base = z.strictObject({ version: z.number().int().positive() })
const decision = z.discriminatedUnion('action', [
  base.extend({
    action: z.enum([
      'accept',
      'decline',
      'withdraw',
      'complete',
      'cash-received',
      'perk-received',
      'cancel-accept',
      'cancel-reject',
    ]),
    text: note.optional(),
  }),
  base.extend({ action: z.enum(['message', 'revise', 'cancel-request']), text: note }),
  base.extend({ action: z.literal('counter'), terms: termsSchema, text: note }),
  base.extend({ action: z.literal('submit'), url: webLink, text: z.string().trim().max(1500).optional() }),
  base.extend({
    action: z.literal('review'),
    stars: z.number().int().min(1).max(5),
    text: note.min(3).max(600),
  }),
])

function requirePermission(
  condition: unknown,
  message = 'This action is unavailable for your role or the current stage.',
) {
  check(condition, message, 403, 'FORBIDDEN')
}

function checkApplication(store: Store, senderId: string, input: Proposal) {
  const listing = getBrief(store, input.briefId!)
  check(listing.ownerId === input.recipientId, 'Apply to the author of this brief.')
  requirePermission(input.makerId === senderId, 'Only the creator doing the work can apply.')
  if (!listing.open) conflict('This brief has closed.')
  if (store.one('SELECT 1 FROM collabs WHERE brief=? AND sender=?', listing.id, senderId)) {
    conflict('You already applied. Check the conversation for updates.')
  }
}

function checkDirect(store: Store, sender: string, input: Proposal) {
  const target = person(store, input.recipientId)
  requirePermission(target.available, 'This member has paused direct requests.')
  requirePermission(
    target.accepts.includes(input.terms.mode),
    'This member does not accept this type of offer.',
  )
  if (
    store.one(
      `SELECT 1 FROM collabs WHERE sender=? AND recipient=? AND brief IS NULL
    AND stage='pending' AND lower(title)=lower(?)`,
      sender,
      input.recipientId,
      input.title,
    )
  ) {
    conflict('You already sent this offer. Check your inbox.')
  }
}

export function propose(store: Store, senderId: string, value: unknown) {
  const input = proposal.parse(value)
  const { makerId, recipientId, terms, title: projectTitle, briefId, message } = input
  check(senderId !== recipientId, 'Choose another member.')
  const sender = person(store, senderId)
  const target = person(store, recipientId)
  missing(target.published && !isBlocked(store, senderId, recipientId), 'Profile')
  check(sender.published, 'Publish your profile first.')
  check(terms.due >= indiaToday(), 'Choose today or a later date.')
  requirePermission(
    [sender, target].some((p) => p.id === makerId && p.role === 'creator'),
    'A creator in this collaboration must receive the offer.',
  )
  if (briefId) checkApplication(store, senderId, input)
  else checkDirect(store, senderId, input)

  const state: RecordState = {
    id: identifier('c'),
    senderId,
    recipientId,
    makerId,
    proposerId: senderId,
    briefId: briefId ?? null,
    title: projectTitle,
    terms,
    stage: 'pending',
    version: 1,
    updatedAt: now(),
    cashReceived: false,
    perkReceived: false,
    revisionsUsed: 0,
    cancelBy: null,
  }
  addRecord(store, state, message)
  return state
}

type Update = Partial<RecordState>
function negotiate(state: RecordState, actor: string, input: Decision): Update {
  const mine = actor === state.proposerId
  requirePermission(
    input.action === 'withdraw' ? mine : !mine,
    'Only the other participant can decide on an offer.',
  )
  switch (input.action) {
    case 'withdraw':
      return { stage: 'withdrawn' }
    case 'decline':
      return { stage: 'declined' }
    case 'accept':
      check(state.terms.due >= indiaToday(), 'Delivery is overdue. Counter with an updated date.')
      return { stage: 'active' }
    case 'counter':
      check(input.terms && input.terms.due >= indiaToday(), 'Choose today or a later date.')
      return { terms: input.terms, proposerId: actor }
    default:
      throw new Problem(409, 'PENDING', 'Agree on the offer before starting work.')
  }
}

function acknowledge(state: RecordState, actor: string, action: Decision['action']): Update {
  requirePermission(actor === state.makerId, 'Only the recipient of the fee or perk can confirm receipt.')
  if (action === 'cash-received') {
    check(state.terms.fee && !state.cashReceived, 'No outstanding fee to confirm.')
    return { cashReceived: true }
  }
  check(state.terms.perk && !state.perkReceived, 'No outstanding perk to confirm.')
  if (state.terms.mode === 'gift') return { perkReceived: true, stage: 'completed', cancelBy: null }
  return { perkReceived: true }
}

function deliver(state: RecordState, actor: string, input: Decision): Update {
  if (state.cancelBy) {
    requirePermission(state.cancelBy !== actor, 'The other person must decide on cancellation.')
    if (input.action === 'cancel-accept') return { stage: 'cancelled', cancelBy: null }
    if (input.action === 'cancel-reject') return { cancelBy: null }
    conflict('Please resolve the cancellation request first.')
  }
  if (input.action === 'cancel-request') return { cancelBy: actor }
  check(state.terms.mode !== 'gift', 'No work is required for a gift.')
  if (input.action === 'submit') {
    requirePermission(actor === state.makerId && state.stage === 'active')
    return { stage: 'submitted' }
  }
  requirePermission(actor !== state.makerId && state.stage === 'submitted')
  if (input.action === 'complete') return { stage: 'completed' }
  if (input.action === 'revise') {
    check(state.revisionsUsed < state.terms.revisions, 'All agreed revisions are used.')
    return { stage: 'active', revisionsUsed: state.revisionsUsed + 1 }
  }
  conflict('This action is unavailable for the current stage.')
}

function transition(store: Store, state: RecordState, actor: string, input: Decision): Update {
  if (state.stage === 'pending') return negotiate(state, actor, input)
  if (!['active', 'submitted', 'completed'].includes(state.stage)) conflict('This conversation has closed.')
  if (input.action === 'message') return {}
  if (input.action === 'cash-received' || input.action === 'perk-received')
    return acknowledge(state, actor, input.action)
  if (state.stage === 'completed') {
    requirePermission(input.action === 'review', 'Work has already finished.')
    if (store.one("SELECT 1 FROM events WHERE collab=? AND actor=? AND action='review'", state.id, actor)) {
      conflict('You already reviewed this collaboration.')
    }
    // Nobody answers a review they have already read.
    const theirs = store.one<{ at: string }>(
      "SELECT at FROM events WHERE collab=? AND action='review'",
      state.id,
    )
    if (theirs && reviewIsOpen(theirs.at, false)) conflict('Reviews for this project have closed.')
    return {}
  }
  return deliver(state, actor, input)
}

export function decide(store: Store, actor: string, id: string, value: unknown) {
  const input = decision.parse(value)
  const state = getRecord(store, id, actor)
  requirePermission(!isBlocked(store, actor, other(state, actor)), 'This conversation is blocked.')
  if (state.version !== input.version) stale()
  if (input.action === 'cash-received') assertReceiptAllowed(store, id)
  const change = transition(store, state, actor, input)
  const { version, ...fields } = input
  const event: HistoryItem = { ...fields, actorId: actor, at: now() }
  recordChange(store, { ...state, ...change, version: version + 1, updatedAt: event.at }, event)
}
