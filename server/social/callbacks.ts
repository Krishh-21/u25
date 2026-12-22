import { createHash } from 'node:crypto'
import express from 'express'
import type { Express } from 'express'
import type { Store } from '../db/store.ts'
import { check, missing, Problem } from '../errors.ts'
import { limit } from '../http.ts'
import { acquire } from '../launch/quota.ts'
import type { SocialProvider } from '../../shared/contracts.ts'
import { review, type Attempts } from './attempts.ts'
import type { grantManager } from './grants.ts'
import { available, day, queueRemoval } from './links.ts'
import type { SocialServices } from './types.ts'

type Consent = ReturnType<typeof grantManager>
type Result = 'review' | 'expired' | 'empty' | 'cancelled' | 'conflict' | 'unavailable'
const capacity = acquire(12)

export async function completeLogin(
  store: Store,
  attempts: Attempts,
  grants: Consent,
  services: SocialServices,
  key: string,
  member: () => string,
  provider: SocialProvider,
  query: Record<string, unknown>,
): Promise<Result> {
  const person = member()
  const attempt = attempts.current(key, person)
  if (!attempt?.login || attempt.method !== provider || query.state !== attempt.login.state) return 'expired'
  const { verifier } = attempt.login
  // The state must be consumed before the first possible yield, even on denial or network failure.
  attempt.login = undefined
  const client = services[provider]
  if (
    !client ||
    query.error !== undefined ||
    typeof query.code !== 'string' ||
    !query.code ||
    query.code.length > 8192
  ) {
    attempts.retire(attempt)
    return query.error === 'access_denied' ? 'cancelled' : 'unavailable'
  }
  const code = query.code
  let grant: string | undefined
  try {
    const response = await capacity(() => client.exchange(code, verifier))
    if (provider === 'youtube') grant = grants.reserve(response, attempt.until)
    if (attempts.current(key, person) !== attempt || member() !== person) return 'expired'
    available(store, person, provider)
    if (!response.accounts.length) return 'empty'
    if (response.accounts.some((c) => c.provider !== provider || !c.url || attempt.revoked?.has(c.subject)))
      return 'unavailable'
    review(attempt, response.accounts)
    attempt.grant = grant
    return 'review'
  } catch (error) {
    if (error instanceof Problem) {
      if (error.code === 'SOCIAL_CONFLICT') return 'conflict'
      if (error.code === 'AUTH' || error.code === 'TERMS_REQUIRED') return 'expired'
    }
    return 'unavailable'
  } finally {
    if (!attempt.choices) {
      attempts.retire(attempt)
      if (grant) {
        queueRemoval(store, grant)
        await grants.tick()
      }
    }
  }
}

const webhook = '/api/v1/webhooks/instagram'
const statusPath = webhook + '/status/'
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

/** External delivery has no app session or custom browser header. Authenticate the exact signed bytes. */
export function socialCallbacks(
  app: Express,
  store: Store,
  attempts: Attempts,
  services: SocialServices,
  origin?: string,
) {
  const { dm, instagram } = services
  if (!dm && !instagram) return
  app.use(webhook, limit(360), (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  if (dm) {
    app.get(webhook, (req, res) => res.type('text/plain').send(dm.challenge(req.query)))
    app.post(webhook, express.raw({ type: 'application/json', limit: '1mb', inflate: false }), (req, res) => {
      attempts.receive(dm.proofs(req.body, req.get('X-Hub-Signature-256') ?? ''))
      res.json({ ok: true })
    })
  }
  if (!instagram || !origin) return
  app.post(
    [webhook + '/deauthorize', webhook + '/deletion'],
    express.urlencoded({ extended: false, limit: '24kb', parameterLimit: 4, inflate: false }),
    (req, res) => {
      const raw = req.body?.signed_request
      check(typeof raw === 'string', 'A signed request is required.', 403, 'FORBIDDEN')
      const event = instagram.signedEvent(raw)
      const until = event.issuedAt + 999 // Signed provider timestamps have second precision.
      attempts.revokeInstagram(event.subject, until)
      const deletion = req.path.toLowerCase().replace(/\/$/, '').endsWith('/deletion')
      const confirmation = digest('featfolk-removal/' + raw).slice(0, 36)
      store.transaction(() => {
        store.run(
          `DELETE FROM social_links WHERE method='instagram' AND practice=0 AND subject=? AND authorized_at<=?`,
          event.subject,
          until,
        )
        if (deletion)
          store.run(
            'INSERT OR IGNORE INTO social_deletions VALUES(?,?)',
            digest(confirmation),
            Date.now() + 7 * day,
          )
      })
      if (deletion) res.json({ url: origin + statusPath + confirmation, confirmation_code: confirmation })
      else res.json({ ok: true })
    },
  )
  app.get(statusPath + ':code', (req, res) => {
    const code = req.params.code
    missing(
      typeof code === 'string' &&
        store.one('SELECT 1 FROM social_deletions WHERE receipt=? AND expires>?', digest(code), Date.now()),
      'Removal receipt',
    )
    res
      .type('text/plain')
      .send('Featfolk has removed the data from this Instagram login. No action is needed.')
  })
}
