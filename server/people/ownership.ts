import { z } from 'zod'
import type { LaunchSite } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { check } from '../errors.ts'
import type { Mailer } from './mail.ts'
import { clearMail, enqueueNotice } from './mail.ts'

export type Ownership = { site: LaunchSite; mail: Mailer }
export const consentFields = { adult: z.literal(true), policyVersion: z.string().min(1).max(64) }
const consent = z.strictObject(consentFields)

export function bindOwnership(store: Store, launch?: Ownership, origin?: string) {
  store.transaction(() => {
    const existing = store.one<{ origin: string }>('SELECT origin FROM secure_instance WHERE id=1')
    if (!launch) {
      if (existing) throw new Error('A protected database requires production settings.')
      return
    }
    const scope = launch.site.rehearsal ? 'local-rehearsal' : origin
    if (!scope || (existing && existing.origin !== scope)) {
      throw new Error('The protected database is bound to a different site.')
    }
    if (existing) return
    // Earlier versions never verified email ownership. Quarantine the old profiles and
    // retire their access until an email reset and a fresh acceptance of current terms.
    store.run('INSERT INTO secure_instance VALUES (1,?,?)', scope, now())
    store.run('DELETE FROM sessions')
    store.run('DELETE FROM recovery')
    store.run(`UPDATE people SET fields=json_set(fields,'$.published',json('false'))
      WHERE id NOT IN (SELECT person FROM closed_members) AND demo=0`)
  })
}

export function verified(store: Store, id: string) {
  return Boolean(store.one('SELECT 1 FROM member_security WHERE person=?', id))
}
export function verify(store: Store, id: string) {
  store.run('INSERT OR IGNORE INTO member_security VALUES(?,?)', id, now())
}
export function accepted(store: Store, id: string, site: LaunchSite) {
  return Boolean(store.one('SELECT 1 FROM consents WHERE person=? AND version=?', id, site.policyVersion))
}
export function acceptTerms(store: Store, id: string, site: LaunchSite, input: unknown) {
  const { policyVersion } = consent.parse(input)
  check(
    policyVersion === site.policyVersion,
    'Review the latest terms before continuing.',
    400,
    'TERMS_CHANGED',
  )
  store.run('INSERT OR IGNORE INTO consents VALUES(?,?,?)', id, policyVersion, now())
}
export function passwordNotice(store: Store, id: string, kind: 'password' | 'recovery' | 'closed') {
  const { email } = store.one<{ email: string }>('SELECT email FROM people WHERE id=?', id)!
  if (kind === 'closed') clearMail(store, email)
  if (kind === 'password') store.run('DELETE FROM email_challenges WHERE email=?', email)
  enqueueNotice(store, email, kind)
}
export function revokeIdentity(store: Store, id: string) {
  passwordNotice(store, id, 'closed')
  store.run('DELETE FROM consents WHERE person=?', id)
  store.run('DELETE FROM member_security WHERE person=?', id)
}
