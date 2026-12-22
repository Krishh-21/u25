import type {
  Profile,
  SocialBadge,
  SocialConnection,
  SocialMethod,
  SocialProvider,
} from '../../shared/contracts.ts'
import { identifier, type Store } from '../db/store.ts'
import { check, missing } from '../errors.ts'
import type { Candidate } from './types.ts'

export const day = 86400000
export const lifetime = 28 * day
type Link = {
  id: string
  person: string
  provider: SocialProvider
  method: SocialMethod
  label: string
  url: string | null
  audience: number | null
  visible: number
  practice: number
  checked_at: number
  expires: number
}

function badge(link: Link): SocialBadge {
  return {
    provider: link.provider,
    label: link.label,
    url: link.url,
    ...(link.audience !== null && { audience: link.audience }),
    checkedAt: new Date(link.checked_at).toISOString(),
    expiresAt: new Date(link.expires).toISOString(),
    practice: Boolean(link.practice),
  }
}

/** Only the owner gets controls. Limited profiles and unpublished members never gain badges.
 * Made-up links reach only viewers who are practising themselves. */
export function projectLinks(store: Store, profiles: Profile[], id: string | undefined, practice: boolean) {
  const members = new Map(profiles.filter((p) => p.published).map((p) => [p.id, p]))
  const rows = store.all<Link>(
    `SELECT id,person,provider,method,label,url,audience,visible,practice,checked_at,expires
     FROM social_links WHERE practice<=? AND expires>? AND (visible=1 OR person=?) ORDER BY rowid`,
    Number(practice),
    Date.now(),
    id ?? null,
  )
  const own: SocialConnection[] = []
  for (const row of rows) {
    const person = members.get(row.person)
    if (person && row.visible) (person.socials ??= []).push(badge(row))
    if (row.person === id)
      own.push({ ...badge(row), id: row.id, visible: Boolean(row.visible), method: row.method })
  }
  return own
}

export function conflictIf(value: unknown) {
  check(
    !value,
    'That account or platform already has a connection. Disconnect it first or contact support.',
    409,
    'SOCIAL_CONFLICT',
  )
}

export function available(store: Store, person: string, provider: SocialProvider) {
  conflictIf(store.one('SELECT 1 FROM social_links WHERE person=? AND provider=?', person, provider))
}

/** Called inside an immediate transaction. DM and login identifiers have different scopes. */
export function attach(
  store: Store,
  person: string,
  method: SocialMethod,
  account: Candidate,
  visible: boolean,
  practice: boolean,
  checkedAt: number,
  grant?: string,
  authorizedAt = checkedAt,
) {
  available(store, person, account.provider)
  conflictIf(
    store.one(
      `SELECT 1 FROM social_links WHERE (method=? AND subject=?) OR
      (provider='instagram' AND ?='instagram' AND (label=? COLLATE NOCASE OR account_id=?))`,
      method,
      account.subject,
      account.provider,
      account.label,
      account.accountId ?? null,
    ),
  )
  store.run(
    `INSERT INTO social_links
    (id,person,provider,method,subject,account_id,label,url,audience,visible,practice,authorized_at,checked_at,expires,grant_id)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    identifier('link'),
    person,
    account.provider,
    method,
    account.subject,
    account.accountId ?? null,
    account.label,
    account.url,
    account.audience ?? null,
    Number(visible),
    Number(practice),
    authorizedAt,
    checkedAt,
    checkedAt + lifetime,
    grant ?? null,
  )
  if (grant)
    store.run(
      'UPDATE social_grants SET due=?,discard=? WHERE id=?',
      Date.now() + day,
      checkedAt + lifetime + day,
      grant,
    )
}

type Evidence = Pick<Candidate, 'subject' | 'label' | 'url'> & {
  method: SocialMethod
  grant_id: string | null
  visibility_version: number
}
export function sharingEvidence(store: Store, person: string, id: string) {
  const row = store.one<Evidence>(
    'SELECT subject,label,url,method,grant_id,visibility_version FROM social_links WHERE id=? AND person=? AND expires>?',
    id,
    person,
    Date.now(),
  )
  missing(row, 'Connection')
  return row
}

/** A later hide decision always wins over an in-flight external recheck. */
export function setVisibility(store: Store, person: string, id: string, visible: boolean, expected?: number) {
  const current = sharingEvidence(store, person, id)
  check(
    !visible || expected === current.visibility_version,
    'Another tab changed visibility. Try again.',
    409,
    'CONFLICT',
  )
  store.run(
    'UPDATE social_links SET visible=?,visibility_version=visibility_version+1 WHERE id=? AND person=?',
    Number(visible),
    id,
    person,
  )
}

export function queueRemoval(store: Store, grant: string) {
  store.run('UPDATE social_grants SET due=0,discard=MIN(discard,?) WHERE id=?', Date.now() + day, grant)
}

type Removed = { grant_id: string | null; provider: SocialProvider }
export function disconnect(store: Store, person: string, id: string) {
  const row = store.one<Removed>(
    'DELETE FROM social_links WHERE id=? AND person=? RETURNING provider,grant_id',
    id,
    person,
  )
  missing(row, 'Connection')
  if (row.grant_id) queueRemoval(store, row.grant_id)
  return row.provider
}

export function forgetSocial(store: Store, person: string) {
  const rows = store.all<Removed>(
    'DELETE FROM social_links WHERE person=? RETURNING provider,grant_id',
    person,
  )
  for (const row of rows) if (row.grant_id) queueRemoval(store, row.grant_id)
}

export function expireLinks(store: Store) {
  if (!store.one('SELECT 1 FROM social_links WHERE expires<=? LIMIT 1', Date.now())) return
  store.transaction(() => {
    const rows = store.all<Removed>(
      'DELETE FROM social_links WHERE expires<=? RETURNING provider,grant_id',
      Date.now(),
    )
    for (const row of rows) if (row.grant_id) queueRemoval(store, row.grant_id)
  })
}
