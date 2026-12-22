import { randomBytes } from 'node:crypto'
import type { Express, Request, Response, Router } from 'express'
import { z } from 'zod'
import type { Store } from '../db/store.ts'
import { check, Problem, success } from '../errors.ts'
import type { TrackRequest } from '../launch/health.ts'
import { acquire } from '../launch/quota.ts'
import { takeSlot } from '../people/mail.ts'
import { oid } from '../people/profiles.ts'
import { forgetFigures } from '../market/results.ts'
import {
  attempts,
  asMessage,
  optionsFor,
  randomToken,
  requireAttempt,
  review,
  simulated,
  simulatedChoices,
  type Attempt,
} from './attempts.ts'
import { completeLogin, socialCallbacks } from './callbacks.ts'
import { grantManager } from './grants.ts'
import { normalizeHandle } from './handles.ts'
import { attach, disconnect, expireLinks, setVisibility, sharingEvidence } from './links.ts'
import type { Candidate, SocialServices } from './types.ts'
import type { SocialMethod } from '../../shared/contracts.ts'

const byId = z.strictObject({ id: oid })
const sharing = byId.extend({ visible: z.boolean() })
const choice = sharing.extend({ choice: z.number().int().nonnegative() })
const username = z.strictObject({ username: z.string().min(1).max(500) })
const login = z.strictObject({ provider: z.enum(['instagram', 'youtube']) })
const base = '/me/social/'
const unavailable = 'This connection method is unavailable. Please try again later.'
const pending =
  'We haven’t matched that message yet. Send the exact code from the requested account, then try again.'
type Auth = (req: Request) => string
type Routes = {
  router: Router
  key: Auth
  member: Auth
  signedIn: Auth
  track: TrackRequest
  answer: (res: Response, id: string) => unknown
}

export function socialService(store: Store, practice: boolean, services: SocialServices = {}) {
  const live = !!(services.youtube || services.instagram || services.dm)
  /** Beside live connections, only the shared sample accounts practise. A member is never simulated. */
  const practising = (person?: string) =>
    practice && (!live || (!!person && !!store.one('SELECT 1 FROM people WHERE id=? AND demo=1', person)))
  const options = (person?: string) => optionsFor(practising(person), services)
  const flows = attempts(store)
  const grants = grantManager(store, services)
  const capacity = acquire(8)

  async function stillAccessible(
    person: string,
    method: SocialMethod,
    account: Pick<Candidate, 'subject' | 'label' | 'url'>,
    grant?: string | null,
  ) {
    if (practising(person) || method === 'instagram') return true
    check(
      takeSlot(store, 'social-confirm:' + person, 20, 600000),
      'Please wait before trying again.',
      429,
      'RATE_LIMIT',
    )
    return capacity(async () => {
      if (method === 'youtube') return !!grant && grants.confirm(grant, account.subject)
      if (!services.dm) throw new Error('Inbox unavailable')
      const current = await services.dm.sender(account.subject)
      return (
        current.subject === account.subject && current.label === account.label && current.url === account.url
      )
    }).catch(() => {
      throw new Problem(503, 'SOCIAL_UNAVAILABLE', unavailable)
    })
  }

  function register({ router, key, member, signedIn, answer, track }: Routes) {
    const find = (req: Request, authorize = member) =>
      flows.get(key(req), authorize(req), byId.parse(req.body).id)
    router.use('/me/social', (_req, _res, next) => {
      expireLinks(store)
      next()
    })
    router.post(
      base + 'pending',
      track(async (req, res) => {
        const session = key(req)
        const attempt = flows.current(session, signedIn(req))
        if (attempt?.proof && services.dm && !attempt.proof.matched && attempt.proof.senders.size) {
          // On focus only confirm a signed sender. A temporary lookup failure keeps the code usable.
          if (member(req) === attempt.person) await matchMessage(attempt, true)
        }
        success(res, flows.pending(session, signedIn(req)))
      }),
    )
    router.post(
      base + 'login',
      track(async (req, res) => {
        const person = member(req)
        const { provider } = login.parse(req.body)
        check(options(person)[provider], unavailable, 503, 'SOCIAL_UNAVAILABLE')
        const attempt = flows.begin(key(req), person, provider)
        if (practising(person)) return success(res, review(attempt, simulatedChoices(person, provider)))
        // A previous channel chooser can have a grant queued for immediate withdrawal.
        // Release it before authorizing the same account again.
        if (provider === 'youtube') {
          await grants.tick()
          requireAttempt(flows.current(key(req), member(req)) === attempt)
        }
        attempt.login = { state: randomToken(), verifier: randomToken() }
        const url = services[provider]!.authorize(attempt.login.state, attempt.login.verifier)
        success(res, { url })
      }),
    )
    router.get(
      base + 'return/:provider',
      track(async (req, res) => {
        const parsed = login.shape.provider.safeParse(req.params.provider)
        if (!parsed.success || !live || req.method !== 'GET')
          return res.redirect(303, '/connect?result=unavailable')
        const result = await completeLogin(
          store,
          flows,
          grants,
          services,
          key(req),
          () => member(req),
          parsed.data,
          req.query,
        ).catch(() => 'expired')
        res.redirect(303, '/connect?result=' + result)
      }),
    )

    router.post(base + 'dm', (req, res) => {
      const person = member(req)
      const inbox = options(person).dm
      check(inbox, unavailable, 503, 'SOCIAL_UNAVAILABLE')
      const handle = '@' + normalizeHandle(username.parse(req.body).username)
      check(handle !== inbox.handle, 'Enter your own Instagram account here.')
      const attempt = flows.begin(key(req), person, 'dm')
      const code = (practising(person) ? 'TRY-' : 'FF-') + randomBytes(8).toString('hex').toUpperCase()
      attempt.proof = { handle, code, senders: new Set() }
      success(res, asMessage(attempt))
    })
    router.post(base + 'practice', (req, res) => {
      check(practising(member(req)), 'Practice messages are disabled here.', 403, 'SOCIAL_UNAVAILABLE')
      const attempt = find(req)
      requireAttempt(attempt.proof)
      attempt.proof.matched = simulated(attempt.person, 'instagram', attempt.proof.handle)
      success(res, asMessage(attempt))
    })
    async function matchMessage(attempt: Attempt, silent = false) {
      const { proof, person } = attempt
      if (proof && !proof.matched && services.dm && proof.senders.size) {
        const allowed = takeSlot(store, 'social-lookup:' + person, 20, 600000)
        if (!allowed && silent) return
        check(allowed, 'Please wait before checking again.', 429, 'RATE_LIMIT')
        const senders = Array.from(proof.senders).reverse()
        const answers = await Promise.allSettled(
          senders.map((sender) => capacity(() => services.dm!.sender(sender))),
        )
        if (flows.current(attempt.key, person) !== attempt || attempt.proof !== proof || proof.matched) return
        for (const [index, result] of answers.entries()) {
          if (result.status === 'rejected') continue
          const candidate = result.value
          const sender = senders[index]
          if (
            candidate.provider === 'instagram' &&
            candidate.subject === sender &&
            candidate.label === proof.handle &&
            candidate.url
          ) {
            proof.matched = candidate
            return
          }
          proof.senders.delete(sender)
        }
        check(silent || !answers.some((a) => a.status === 'rejected'), unavailable, 503, 'SOCIAL_UNAVAILABLE')
      }
    }
    router.post(
      base + 'verify',
      track(async (req, res) => {
        const attempt = find(req)
        const { proof } = attempt
        requireAttempt(proof)
        await matchMessage(attempt)
        requireAttempt(find(req) === attempt && attempt.proof === proof)
        check(proof.matched, pending, 409, 'DM_WAITING')
        return success(res, review(attempt, [proof.matched]))
      }),
    )

    router.post(
      base + 'cancel',
      track(async (req, res) => {
        const attempt = find(req, signedIn)
        flows.retire(attempt)
        if (attempt.grant) await grants.tick()
        answer(res, signedIn(req))
      }),
    )
    router.post(
      base + 'connect',
      track(async (req, res) => {
        const input = choice.parse(req.body)
        const person = member(req)
        const selected = flows.get(key(req), person, input.id)
        requireAttempt(selected.choices && selected.checkedAt !== undefined)
        const account = selected.choices[input.choice]
        check(account, 'Choose an account from the list.')
        if (!(await stillAccessible(person, selected.method, account, selected.grant))) {
          flows.retire(selected)
          if (selected.grant) await grants.tick()
          requireAttempt(false)
        }
        store.transaction(() => {
          const attempt = flows.get(key(req), member(req), input.id)
          requireAttempt(
            attempt === selected &&
              attempt.checkedAt !== undefined &&
              attempt.choices?.[input.choice] === account,
          )
          requireAttempt(
            practising(person) ||
              attempt.method !== 'youtube' ||
              (attempt.grant &&
                store.one('SELECT 1 FROM social_grants WHERE id=? AND due>?', attempt.grant, Date.now())),
          )
          attach(
            store,
            person,
            attempt.method,
            account,
            input.visible,
            practising(person),
            attempt.checkedAt,
            attempt.grant,
            attempt.started,
          )
        })
        selected.grant = undefined
        flows.clear(person, account.provider)
        answer(res, person)
      }),
    )
    router.post(
      base + 'visibility',
      track(async (req, res) => {
        const { id, visible } = sharing.parse(req.body)
        const person = visible ? member(req) : signedIn(req)
        const proof = visible ? sharingEvidence(store, person, id) : undefined
        const valid = !proof || (await stillAccessible(person, proof.method, proof, proof.grant_id))
        store.transaction(() => {
          check((visible ? member(req) : signedIn(req)) === person, 'Sign in again.', 401, 'AUTH')
          if (!valid) disconnect(store, person, id)
          else setVisibility(store, person, id, visible, proof?.visibility_version)
        })
        if (!valid) {
          if (proof?.grant_id) await grants.tick()
          throw new Problem(
            410,
            'SOCIAL_EXPIRED',
            'Access changed. Connect the account again before sharing it.',
          )
        }
        answer(res, person)
      }),
    )
    router.post(
      base + 'disconnect',
      track(async (req, res) => {
        const actor = signedIn(req)
        const { id } = byId.parse(req.body)
        const provider = store.transaction(() => disconnect(store, signedIn(req), id))
        flows.clear(actor, provider)
        forgetFigures(store)
        if (provider === 'youtube') await grants.tick()
        answer(res, signedIn(req))
      }),
    )
  }

  /** Reads public figures for a video on the member's own connected channel. */
  async function figures(person: string, video: string) {
    check(
      takeSlot(store, 'social-figures:' + person, 20, 600000),
      'Please wait before checking again.',
      429,
      'RATE_LIMIT',
    )
    const found = await capacity(() => grants.figures(person, video))
    check(found, 'That video isn’t on your connected channel, or isn’t public.', 409, 'SOCIAL_CONFLICT')
    return found
  }

  const closed = (id: string) => {
    flows.clear(id)
    return grants.tick()
  }
  function worker() {
    let running: Promise<void> | undefined
    const tick = () => {
      if (running) return
      running = (async () => {
        flows.sweep(true)
        expireLinks(store)
        forgetFigures(store)
        store.run('DELETE FROM social_deletions WHERE expires<=?', Date.now())
        await grants.tick()
      })()
        .catch(() => console.error('Social connection maintenance unavailable.'))
        .finally(() => {
          running = undefined
        })
    }
    const timer = setInterval(tick, 30000).unref()
    tick()
    return async () => {
      clearInterval(timer)
      await running
    }
  }
  return {
    register,
    options,
    practising,
    figures,
    closed,
    worker,
    callbacks: (app: Express, origin?: string) => socialCallbacks(app, store, flows, services, origin),
    expire: () => expireLinks(store),
  }
}
