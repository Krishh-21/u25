import type { AccountExport, LaunchSite } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { check } from '../errors.ts'
import { snapshot } from '../market/snapshot.ts'

/** Allowlist member-owned data. Do not serialize a whole catalog, any other account or authentication material. */
export function exportAccount(store: Store, id: string, demo: boolean, site?: LaunchSite): AccountExport {
  const {
    me,
    email,
    briefs,
    collabs,
    saved,
    blocked,
    check: profileCheck,
    cases,
    payoutLinked,
    connections,
    campaigns,
  } = snapshot(store, id, demo, site)
  check(me && email && !me.demo, 'Sign in with a member account.', 403, 'DEMO')
  const reports = store.all<AccountExport['reports'][number]>(
    'SELECT target profileId,collab collabId,reason,created_at AS at FROM reports WHERE author=? ORDER BY rowid',
    id,
  )
  return {
    ...(site && {
      check: profileCheck ? { ...profileCheck, proof: undefined } : undefined,
      cases,
      payoutLinked,
      emailVerifiedAt: store.one<{ at: string }>(
        'SELECT email_verified_at at FROM member_security WHERE person=?',
        id,
      )?.at,
      consent: store.all<{ policyVersion: string; acceptedAt: string }>(
        'SELECT version policyVersion,accepted_at acceptedAt FROM consents WHERE person=? ORDER BY accepted_at',
        id,
      ),
    }),
    format: 'featfolk-account-v1',
    exportedAt: now(),
    email,
    profile: me,
    connections,
    briefs: briefs.filter((brief) => brief.ownerId === id),
    collabs,
    ...(campaigns && { campaigns }),
    saved,
    blocked,
    reports,
  }
}
