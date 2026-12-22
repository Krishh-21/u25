import { z } from 'zod'
import type { Store } from '../db/store.ts'
import { identifier, now } from '../db/store.ts'
import { isRestricted } from '../db/moderation.ts'
import { check, missing } from '../errors.ts'
import { oid, person } from '../people/profiles.ts'
import { getRecord, other } from './history.ts'

export function isBlocked(store: Store, a: string, b: string) {
  return (
    isRestricted(store, a) ||
    isRestricted(store, b) ||
    Boolean(
      store.one(
        `SELECT 1 FROM blocks WHERE (person=? AND target=?)
    OR (person=? AND target=?)`,
        a,
        b,
        b,
        a,
      ),
    )
  )
}

export function contactRules(store: Store, id: string) {
  const rows = store.all<{ person: string; target: string }>(
    'SELECT * FROM blocks WHERE person=? OR target=?',
    id,
    id,
  )
  const paused = store.all<{ person: string }>(`SELECT person FROM restrictions WHERE reinstated_at IS NULL
    UNION ALL SELECT person FROM closed_members`)
  return {
    blocked: rows.filter((row) => row.person === id).map((row) => row.target),
    hidden: new Set([
      ...rows.map((row) => (row.person === id ? row.target : row.person)),
      ...paused.map((row) => row.person),
    ]),
  }
}

function knownContact(store: Store, me: string, target: string) {
  const profile = person(store, target)
  check(me !== target, 'Choose someone else.')
  missing(
    profile.published ||
      store.one(
        `SELECT 1 FROM collabs
    WHERE (sender=? AND recipient=?) OR (recipient=? AND sender=?)`,
        me,
        target,
        me,
        target,
      ),
    'Profile',
  )
}

export function block(store: Store, me: string, target: string, enabled: boolean) {
  if (enabled) {
    knownContact(store, me, target)
    store.run('INSERT OR IGNORE INTO blocks VALUES(?,?)', me, target)
  } else store.run('DELETE FROM blocks WHERE person=? AND target=?', me, target)
}

const reportSchema = z.strictObject({
  profileId: oid,
  collabId: oid.optional(),
  reason: z.string().trim().min(5).max(1000),
})
export function report(store: Store, me: string, input: unknown) {
  const { profileId, collabId, reason } = reportSchema.parse(input)
  knownContact(store, me, profileId)
  if (collabId) {
    const record = getRecord(store, collabId, me)
    check(other(record, me) === profileId, 'Choose the person from this collaboration.')
  }
  const reference = identifier('r')
  store.run(
    `INSERT INTO reports(id,author,target,reason,collab,created_at)
    VALUES(?,?,?,?,?,?)`,
    reference,
    me,
    profileId,
    reason,
    collabId ?? null,
    now(),
  )
  return reference
}

export function save(store: Store, me: string, id: string, enabled: boolean) {
  if (!enabled) return store.run('DELETE FROM saved WHERE person=? AND target=?', me, id)
  const collab = store.one('SELECT 1 FROM collabs WHERE id=? AND (sender=? OR recipient=?)', id, me, me)
  if (!collab) {
    const profileId = store.one<{ owner: string }>('SELECT owner FROM briefs WHERE id=?', id)?.owner ?? id
    missing(person(store, profileId).published && !isBlocked(store, me, profileId))
  }
  store.run('INSERT OR IGNORE INTO saved(person,target) VALUES(?,?)', me, id)
}
