import { randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import { z } from 'zod'
import type { ProfileCheck, Role } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { identifier, now } from '../db/store.ts'
import { check, conflict, missing } from '../errors.ts'
import { webLink } from '../people/profiles.ts'
import { member, dayAgo } from './member.ts'

type CheckRow = Pick<ProfileCheck, 'id' | 'status' | 'url' | 'createdAt'> & {
  proof: string | null
  note: string | null
  decidedAt: string | null
}
type Listing = Pick<ProfileCheck, 'id' | 'url' | 'createdAt' | 'decidedAt'> & {
  person: string
  name: string
  role: Role
}
export type Disconnect = (store: Store, personId: string) => void
const dailyRequests = 5
const hiddenControl = /[\p{Bidi_Control}\p{Cc}]/u

// The server never fetches member links. The operator reviews the published page independently.
const request = z.strictObject({
  url: webLink.refine((value) => {
    if (!URL.canParse(value) || hiddenControl.test(value)) return false
    const { hostname, port } = new URL(value)
    const host = hostname.replace(/\.$/, '')
    return (
      !port &&
      host.includes('.') &&
      !isIP(host) &&
      !host.startsWith('[') &&
      !/\.(?:localhost|local|internal|lan|home|arpa)$/.test(host)
    )
  }, 'Choose a public HTTPS page on the standard port.'),
})

export function requestCheck(store: Store, id: string, input: unknown): void {
  const { url } = request.parse(input)
  const profile = member(store, id)
  check(profile.published, 'Publish your profile before requesting a check.')
  check(!hiddenControl.test(profile.name), 'Remove hidden control characters from your display name.')
  check(profile.links.includes(url), 'Choose a link already on your profile.')
  if (store.one("SELECT 1 FROM profile_checks WHERE person=? AND status IN ('pending','approved')", id)) {
    conflict('Your profile already has a check.')
  }
  const recent = store.one<{ n: number }>(
    'SELECT count(*) n FROM profile_checks WHERE person=? AND created_at>=?',
    id,
    dayAgo(),
  )!
  check(recent.n < dailyRequests, 'Please wait before making more check requests.', 429, 'LIMIT')
  const proof = 'featfolk-' + randomBytes(12).toString('hex')
  store.run('DELETE FROM profile_checks WHERE person=? AND created_at<?', id, dayAgo())
  store.run("UPDATE profile_checks SET url='',name='',note=NULL WHERE person=?", id)
  store.run(
    `INSERT INTO profile_checks(id,person,status,name,url,proof,created_at)
    VALUES(?,?,'pending',?,?,?,?)`,
    identifier('check'),
    id,
    profile.name,
    url,
    proof,
    now(),
  )
}

export function cancelCheck(store: Store, id: string): void {
  const changed = store.run(
    `UPDATE profile_checks SET status='cancelled',decided_at=?,proof=NULL,url='',name=''
    WHERE person=? AND status='pending'`,
    now(),
    id,
  )
  if (!changed.changes) conflict('No pending check to cancel.')
}

export function invalidateCheck(store: Store, id: string): void {
  store.run(
    `UPDATE profile_checks SET status='revoked',proof=NULL,decided_at=?,note=?
    WHERE person=? AND status IN ('approved','pending')`,
    now(),
    'Profile details or visibility changed. Request a fresh check when ready.',
    id,
  )
}

export function latestCheck(store: Store, id: string): ProfileCheck | undefined {
  const row = store.one<CheckRow>(
    `SELECT id,status,url,proof,note,created_at createdAt,decided_at decidedAt
    FROM profile_checks WHERE person=? AND status!='cancelled' ORDER BY rowid DESC LIMIT 1`,
    id,
  )
  if (!row || !row.url) return
  const { proof, note, decidedAt, ...summary } = row
  return { ...summary, ...(proof && { proof }), ...(note && { note }), ...(decidedAt && { decidedAt }) }
}

export function checkedIds(store: Store): Set<string> {
  const rows = store.all<{
    person: string
  }>(`SELECT c.person FROM profile_checks c JOIN people p ON p.id=c.person
    WHERE c.status='approved' AND json_extract(p.fields,'$.published')=1 AND json_extract(p.fields,'$.name')=c.name
    AND EXISTS (SELECT 1 FROM json_each(p.fields,'$.links') link WHERE link.value=c.url)`)
  return new Set(rows.map((r) => r.person))
}

export function listChecks(store: Store, status: 'pending' | 'approved'): Listing[] {
  // Do not reveal the expected proof. Approval requires copying it from the linked page.
  const rows = store.all<Omit<Listing, 'decidedAt'> & { decidedAt: string | null }>(
    `SELECT c.id,c.person,p.role,c.name,c.url,c.created_at createdAt,c.decided_at decidedAt
    FROM profile_checks c JOIN people p ON c.person=p.id WHERE c.status=? ORDER BY c.created_at,c.rowid`,
    status,
  )
  return rows.map(({ decidedAt, ...item }) => (decidedAt ? { ...item, decidedAt } : item))
}

type Decision = 'approve' | 'decline' | 'revoke'
type Evidence = { person: string; name: string; url: string; proof: string | null }

function pageKey(url: string): string {
  const page = new URL(url)
  return page.hostname.replace(/\.$/, '') + page.pathname.replace(/\/+$/, '') + page.search
}

function confirmProof(store: Store, claim: Evidence, proof: string): void {
  check(proof === claim.proof, 'Enter the exact proof visible on the member’s public page.')
  const profile = member(store, claim.person)
  if (!profile.published || profile.name !== claim.name || !profile.links.includes(claim.url)) {
    conflict('This profile changed. Ask the member to request a new check.')
  }
  // This manual decision runs offline under a write lock. Preserve the original link in the member's record.
  const page = pageKey(claim.url)
  const approved = store.all<{ url: string }>("SELECT url FROM profile_checks WHERE status='approved'")
  if (approved.some(({ url }) => pageKey(url) === page)) {
    conflict('Another profile is already approved for this page. Review its ownership first.')
  }
}

export function decideCheck(
  store: Store,
  action: Decision,
  id: string,
  value: string,
  disconnect: Disconnect,
): string {
  return store.transaction(() => {
    const expected = action === 'revoke' ? 'approved' : 'pending'
    const row = store.one<Evidence>(
      'SELECT person,name,url,proof FROM profile_checks WHERE id=? AND status=?',
      id,
      expected,
    )
    missing(row, 'Check')
    if (action === 'approve') confirmProof(store, row, value)
    const note = action === 'approve' ? null : z.string().trim().min(3).max(500).parse(value)
    const status = { approve: 'approved', decline: 'declined', revoke: 'revoked' }[action]
    store.run(
      'UPDATE profile_checks SET status=?,decided_at=?,proof=NULL,note=? WHERE id=?',
      status,
      now(),
      note,
      id,
    )
    if (action === 'revoke') disconnect(store, row.person)
    return 'Profile check ' + status + '.'
  })
}
