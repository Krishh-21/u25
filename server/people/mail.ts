import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { roles } from '../../shared/contracts.ts'
import type { EmailRequest } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { check } from '../errors.ts'

type Notice = 'password' | 'recovery' | 'closed'
export type Delivery = {
  id: string
  kind: EmailRequest['purpose'] | Notice | 'alert'
  email: string
  code?: string
  count?: number // for 'alert': how many things are waiting
  link?: string
}
export type Mailer = { key: Buffer; send: (delivery: Delivery) => Promise<void> }
export const emailAddress = z.string().trim().max(254).toLowerCase().pipe(z.email())
const codeRequest = z.strictObject({
  email: emailAddress,
  purpose: z.enum(['signup', 'reset']),
  role: z.enum(roles),
})
const hour = 3_600_000
const day = 24 * hour
const validity = 10 * 60_000
type Challenge = EmailRequest & { id: string; person: string | null; attempts: number }

export function limitKey(service: Mailer, kind: string, value: string) {
  return createHmac('sha256', service.key)
    .update(JSON.stringify([kind, value]))
    .digest('hex')
}

// A transient database copy alone cannot reveal a code. The worker can reconstruct the
// same message for an idempotent retry. New challenges always have a fresh random ID.
function codeFor(service: Mailer, proof: Challenge) {
  const digits = createHmac('sha256', service.key)
    .update(JSON.stringify(['featfolk-code-v1', proof.id, proof.purpose, proof.role, proof.email]))
    .digest()
    .readUIntBE(0, 6)
  return String(digits % 100_000_000).padStart(8, '0')
}

export function takeSlot(store: Store, bucket: string, max: number, windowMs: number, delay = 0) {
  const at = Date.now()
  return Boolean(
    store.run(
      `INSERT INTO auth_limits(bucket,hits,recent,expires) VALUES(?,1,?,?)
    ON CONFLICT(bucket) DO UPDATE SET
    hits=CASE WHEN expires<=? THEN 1 ELSE hits+1 END,
    expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END, recent=excluded.recent
    WHERE expires<=? OR (hits<? AND recent<=?)`,
      bucket,
      at,
      at + windowMs,
      at,
      at,
      at,
      max,
      at - delay,
    ).changes,
  )
}

export function canReset(store: Store, person: string, migrationDigest?: string) {
  return Boolean(
    store.one(
      `SELECT 1 FROM member_security WHERE person=?
    UNION ALL SELECT 1 FROM migration_proofs WHERE person=? AND digest=? AND expires>?`,
      person,
      person,
      migrationDigest ?? '',
      Date.now(),
    ),
  )
}

export function requestCode(store: Store, service: Mailer, body: unknown, migrationDigest?: string) {
  const { role, email, purpose } = codeRequest.parse(body)
  store.transaction(() => {
    const member = store.one<{ id: string; role: string }>('SELECT id,role FROM people WHERE email=?', email)
    if (purpose === 'reset' && member && !canReset(store, member.id, migrationDigest)) return
    if (!takeSlot(store, limitKey(service, 'mail-' + purpose, email), 5, hour, 60_000)) return
    if (purpose === 'signup' ? Boolean(member) : member?.role !== role) return
    if (!takeSlot(store, 'transactional-email', 500, hour)) return
    const id = randomUUID()
    const expires = Date.now() + validity
    store.run('DELETE FROM email_challenges WHERE email=? AND purpose=?', email, purpose)
    store.run(
      'INSERT INTO email_challenges(id,purpose,email,role,person,expires) VALUES(?,?,?,?,?,?)',
      id,
      purpose,
      email,
      role,
      member?.id ?? null,
      expires,
    )
    store.run(
      'INSERT INTO mail_outbox(id,email,kind,challenge,run_at,expires) VALUES(?,?,?,?,?,?)',
      randomUUID(),
      email,
      purpose,
      id,
      Date.now(),
      expires,
    )
  })
  return { requested: true as const }
}

export function redeem<T>(
  store: Store,
  service: Mailer,
  input: EmailRequest & { code: string },
  accept: (person: string | null) => T,
) {
  const { email, role, purpose, code } = input
  const result = store.transaction(() => {
    const proof = store.one<Challenge>(
      `SELECT * FROM email_challenges
      WHERE email=? AND role=? AND purpose=? AND expires>? AND attempts<5`,
      email,
      role,
      purpose,
      Date.now(),
    )
    if (!proof) return
    if (!/^\d{8}$/.test(code) || !timingSafeEqual(Buffer.from(code), Buffer.from(codeFor(service, proof)))) {
      store.run('UPDATE email_challenges SET attempts=attempts+1 WHERE id=?', proof.id)
      return
    }
    store.run('DELETE FROM email_challenges WHERE id=?', proof.id)
    return { value: accept(proof.person) }
  })
  // Commit a failed attempt before raising the public error. A failed credential write instead
  // rolls the whole transaction back, so two clients cannot both redeem the same proof.
  check(result, 'Check the code, email and account type, or request a new code.', 401, 'EMAIL_CODE')
  return result.value
}

export function enqueueNotice(store: Store, email: string, kind: Notice) {
  store.run(
    'INSERT INTO mail_outbox(id,email,kind,run_at,expires) VALUES(?,?,?,?,?)',
    randomUUID(),
    email,
    kind,
    Date.now(),
    Date.now() + day,
  )
}
export function clearMail(store: Store, email: string) {
  store.run('DELETE FROM email_challenges WHERE email=?', email)
  store.run('DELETE FROM mail_outbox WHERE email=?', email)
}
export function expireMail(store: Store) {
  const now = Date.now()
  store.run('DELETE FROM email_challenges WHERE expires<=?', now)
  store.run('DELETE FROM migration_proofs WHERE expires<=?', now)
  store.run('DELETE FROM auth_limits WHERE expires<=?', now)
  store.run('DELETE FROM mail_outbox WHERE expires<=?', now)
}
export function mailStats(store: Store) {
  return store.one<{ queued: number; failed: number }>(`SELECT
    count(*) FILTER(WHERE failed=0) queued,count(*) FILTER(WHERE failed=1) failed FROM mail_outbox`)!
}

type Item = Delivery & { challenge: string | null; attempts: number }
function claim(store: Store, service: Mailer) {
  return store.transaction(() => {
    const item = store.one<Item>(
      `SELECT * FROM mail_outbox WHERE failed=0 AND run_at<=? AND expires>?
      ORDER BY run_at,rowid LIMIT 1`,
      Date.now(),
      Date.now(),
    )
    if (!item) return
    const { id, email, kind, attempts, challenge } = item
    const proof = challenge
      ? store.one<Challenge>('SELECT * FROM email_challenges WHERE id=?', challenge)
      : undefined
    const mail: Delivery = { id, email, kind, ...(proof ? { code: codeFor(service, proof) } : {}) }
    store.run('UPDATE mail_outbox SET attempts=attempts+1,run_at=? WHERE id=?', Date.now() + 30_000, id)
    return { mail, attempts: attempts + 1 }
  })
}
class DeclinedDelivery extends Error {}

/** Bounded worker. Never hold a DB transaction across a provider request. */
export async function flushMail(store: Store, service: Mailer, limit = 12) {
  for (let i = 0; i < limit; i++) {
    const job = claim(store, service)
    if (!job) return
    const { mail, attempts } = job
    try {
      await service.send(mail)
    } catch (error) {
      const failed = error instanceof DeclinedDelivery || attempts >= 5
      store.run(
        'UPDATE mail_outbox SET run_at=?,failed=? WHERE id=? AND attempts=?',
        Date.now() + Math.min(80, 5 * 2 ** attempts) * 1000,
        Number(failed),
        mail.id,
        attempts,
      )
      continue
    }
    store.run('DELETE FROM mail_outbox WHERE id=?', mail.id)
  }
}

export function resend(config: {
  apiKey: string
  from: string
  operator: string
  supportEmail: string
}): Mailer['send'] {
  const subjects = {
    signup: 'Verify your email',
    reset: 'Reset your password',
    password: 'Your password changed',
    recovery: 'A new recovery code was created',
    closed: 'Your account was closed',
    alert: 'Something is waiting for you',
  }
  return async ({ id, email, kind, code, count = 1, link }) => {
    const subject = subjects[kind]
    const text =
      kind === 'alert'
        ? 'You have ' +
          (count === 1 ? '1 new notification' : count + ' new notifications') +
          ' on Featfolk.\n\n' +
          (link ? link + '\n\n' : '') +
          'You asked for these emails. Turn them off any time on the Notifications page.'
        : code
          ? subject +
            ' on Featfolk with this one-time code.\n\n' +
            code +
            '\n\nIt expires in 10 minutes. Never share the code. If you did not request it, ignore this message.'
          : subject + ' on Featfolk. If this was unexpected, contact ' + config.supportEmail + ' immediately.'
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + config.apiKey,
        'Idempotency-Key': id,
      },
      body: JSON.stringify({
        from: config.from,
        to: [email],
        subject: subject + ' · Featfolk',
        text: text + '\n\n' + config.operator,
      }),
    })
    await response.body?.cancel()
    if (response.ok) return
    if (response.status >= 400 && response.status < 500 && ![408, 409, 425, 429].includes(response.status)) {
      throw new DeclinedDelivery()
    }
    throw new Error('Mail service unavailable.')
  }
}
