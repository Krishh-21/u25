import { createHash, randomBytes } from 'node:crypto'
import type {
  SocialDm,
  SocialMethod,
  SocialOptions,
  SocialPending,
  SocialProvider,
  SocialReview,
} from '../../shared/contracts.ts'
import { identifier, type Store } from '../db/store.ts'
import { check } from '../errors.ts'
import { takeSlot } from '../people/mail.ts'
import { available, queueRemoval } from './links.ts'
import type { Candidate, IncomingProof, SocialServices } from './types.ts'

export const duration = 10 * 60_000
export const providerOf = (method: SocialMethod): SocialProvider => (method === 'dm' ? 'instagram' : method)
export type Attempt = {
  id: string
  person: string
  key: string
  method: SocialMethod
  started: number
  until: number
  login?: { state: string; verifier: string }
  proof?: { handle: string; code: string; senders: Set<string>; matched?: Candidate }
  choices?: Candidate[]
  grant?: string
  revoked?: Set<string>
  checkedAt?: number
}

export function optionsFor(practice: boolean, services: SocialServices): SocialOptions {
  if (practice)
    return { practice: true, instagram: true, youtube: true, dm: { handle: '@featfolk_practice', url: null } }
  const dm = services.dm
  return {
    practice: false,
    instagram: !!services.instagram,
    youtube: !!services.youtube,
    ...(dm && { dm: { handle: dm.handle, url: dm.url } }),
  }
}

export function simulated(person: string, provider: SocialProvider, handle?: string): Candidate {
  const suffix = createHash('sha256').update(person).digest('hex').slice(0, 8)
  const label = provider === 'instagram' ? (handle ?? '@practice_' + suffix) : 'Practice studio ' + suffix
  return { provider, label, subject: 'practice/' + label, url: null }
}

export function simulatedChoices(person: string, provider: SocialProvider): Candidate[] {
  const first = simulated(person, provider)
  if (provider === 'instagram') return [first]
  return [
    first,
    { ...first, subject: first.subject + '/shorts', label: first.label.replace('studio', 'shorts') },
  ]
}

export const randomToken = () => randomBytes(32).toString('base64url')
export function requireAttempt(value: unknown): asserts value {
  check(value, 'This check has ended. Start a new one.', 410, 'SOCIAL_EXPIRED')
}

export function asMessage(attempt: Attempt): SocialDm {
  requireAttempt(attempt.proof)
  const { handle, code, matched } = attempt.proof
  return {
    kind: 'dm',
    id: attempt.id,
    handle,
    code,
    received: !!matched,
    expiresAt: new Date(attempt.until).toISOString(),
  }
}

export function asReview(attempt: Attempt): SocialReview {
  requireAttempt(attempt.choices)
  return {
    kind: 'review',
    id: attempt.id,
    method: attempt.method,
    expiresAt: new Date(attempt.until).toISOString(),
    choices: attempt.choices.map(({ provider, label, url, audience }) => ({
      provider,
      label,
      url,
      ...(audience !== undefined && { audience }),
    })),
  }
}

export function review(attempt: Attempt, accounts: Candidate[]) {
  attempt.login = undefined
  attempt.proof = undefined
  attempt.choices = accounts
  attempt.checkedAt = Date.now()
  return asReview(attempt)
}

/** Bounded to one attempt per session in this single-instance service. A restart invalidates all proofs. */
export function attempts(store: Store) {
  const active = new Map<string, Attempt>()
  function retire(attempt: Attempt) {
    if (active.get(attempt.key) !== attempt) return
    if (attempt.grant) queueRemoval(store, attempt.grant)
    active.delete(attempt.key)
  }
  function sweep(checkSessions = false) {
    for (const attempt of active.values()) {
      if (
        attempt.until <= Date.now() ||
        (checkSessions &&
          !store.one(
            'SELECT 1 FROM sessions WHERE digest=? AND person=? AND expires>?',
            attempt.key,
            attempt.person,
            Date.now(),
          ))
      )
        retire(attempt)
    }
  }
  function current(key: string, person: string) {
    const attempt = active.get(key)
    if (!attempt) return
    if (attempt.until > Date.now() && attempt.person === person) return attempt
    retire(attempt)
  }
  function begin(key: string, person: string, method: SocialMethod) {
    available(store, person, providerOf(method))
    check(
      takeSlot(store, 'social-start:' + person, 12, duration),
      'Please wait before starting another check.',
      429,
      'RATE_LIMIT',
    )
    sweep()
    const previous = active.get(key)
    if (previous) retire(previous)
    check(active.size < 2000, 'Please try linking your account later.', 503, 'SOCIAL_UNAVAILABLE')
    const started = Date.now()
    const attempt: Attempt = {
      id: identifier('proof'),
      person,
      key,
      method,
      started,
      until: started + duration,
    }
    active.set(key, attempt)
    return attempt
  }
  function get(key: string, person: string, id: string) {
    const found = current(key, person)
    requireAttempt(found && found.id === id)
    return found
  }
  function pending(key: string, person: string): SocialPending | null {
    const attempt = current(key, person)
    if (attempt?.proof) return asMessage(attempt)
    if (attempt?.choices) return asReview(attempt)
    return null
  }
  function clear(person: string, provider?: SocialProvider) {
    for (const a of active.values())
      if (a.person === person && (!provider || providerOf(a.method) === provider)) retire(a)
  }

  // Only a valid signed notification can reach this point. Resolve a sender on the
  // member's explicit request, so arbitrary Instagram traffic cannot trigger outbound lookups.
  function receive(events: IncomingProof[]) {
    const codes = new Map<string, Attempt>()
    for (const attempt of active.values()) if (attempt.proof) codes.set(attempt.proof.code, attempt)
    for (const event of events) {
      const attempt = codes.get(event.code)
      if (
        !attempt?.proof ||
        attempt.started > event.timestamp ||
        event.timestamp >= attempt.until ||
        attempt.until <= Date.now()
      )
        continue
      const senders = attempt.proof.senders
      senders.delete(event.sender)
      if (senders.size === 4) senders.delete(senders.values().next().value!)
      senders.add(event.sender)
    }
  }
  function revokeInstagram(subject: string, when: number) {
    for (const a of active.values()) {
      if (a.method !== 'instagram' || a.started > when) continue
      if (a.choices?.some((c) => c.subject === subject)) retire(a)
      else if (!a.choices) (a.revoked ??= new Set()).add(subject)
    }
  }
  return { begin, get, current, pending, receive, revokeInstagram, sweep, clear, retire }
}

export type Attempts = ReturnType<typeof attempts>
