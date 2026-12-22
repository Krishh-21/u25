import { z } from 'zod'
import type { Brief, Collab, Notice, NoticePrefs, Profile, SocialConnection } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { check } from '../errors.ts'
import { indiaToday } from '../terms.ts'

/** Only the reader's place and choices are stored. Every notice is worked out from the records themselves. */
export const noticeSchema = `
CREATE TABLE IF NOT EXISTS notice_state (
  person TEXT PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
  read_to TEXT NOT NULL DEFAULT '',
  calls INTEGER NOT NULL DEFAULT 1 CHECK(calls IN (0,1)),
  reminders INTEGER NOT NULL DEFAULT 1 CHECK(reminders IN (0,1))
) STRICT;
`
const most = 60
const day = 86_400_000
const callWindow = 14 * day
type Row = { read_to: string; calls: number; reminders: number }
type Draft = Omit<Notice, 'read'> & { version?: number }

function stateOf(store: Store, id: string): Row {
  return (
    store.one<Row>('SELECT read_to,calls,reminders FROM notice_state WHERE person=?', id) ?? {
      read_to: '',
      calls: 1,
      reminders: 1,
    }
  )
}

/** What the other person did. A run of unread messages is one notice, so a chat can't bury an offer. */
function projectNotices(c: Collab, me: string, seen: number): Draft[] {
  const theirs = c.history
    .map((event, index) => ({ ...event, version: index + 1 }))
    .filter((event) => event.actorId !== me)
  const messages = theirs.filter((event) => event.action === 'message')
  const latest = messages.at(-1)
  return theirs
    .filter((event) => event.action !== 'message' || event === latest)
    .map(({ action, actorId, at, version }) => ({
      id: c.id + ':' + version,
      kind: 'project',
      at,
      collabId: c.id,
      actorId,
      action,
      version,
      ...(action === 'message' && { count: Math.max(1, messages.filter((m) => m.version > seen).length) }),
    }))
}

/** One notice per draft, one for its latest feedback, and one for the newest results. */
function toolNotices(c: Collab, me: string): Draft[] {
  const them = c.senderId === me ? c.recipientId : c.senderId
  const about = { collabId: c.id, actorId: them }
  const latest = c.results
    ?.map((r) => r.savedAt)
    .sort()
    .at(-1)
  return [
    ...(c.drafts ?? []).flatMap((draft): Draft[] => {
      const notes = draft.notes.filter((n) => n.authorId === them)
      const last = notes.at(-1)
      return [
        ...(draft.authorId === them
          ? [{ ...about, id: draft.id, kind: 'draft' as const, at: draft.createdAt }]
          : []),
        ...(last
          ? [{ ...about, id: last.id, kind: 'feedback' as const, at: last.at, count: notes.length }]
          : []),
      ]
    }),
    ...(latest && c.makerId === them
      ? [{ ...about, id: c.id + ':result:' + latest, kind: 'result' as const, at: latest }]
      : []),
  ]
}

/** For whoever owes the next step: two days ahead, on the day, and once it is late. */
function reminder(c: Collab, me: string): Draft[] {
  const payer = c.makerId === c.senderId ? c.recipientId : c.senderId
  const doer = c.terms.mode === 'gift' ? payer : c.makerId
  if (c.stage !== 'active' || c.cancelBy || doer !== me) return []
  const due = Date.parse(c.terms.due + 'T00:00:00+05:30')
  const left = Math.round((Date.parse(indiaToday() + 'T00:00:00+05:30') - due) / day)
  const step = [1, 0, -2].find((offset) => left >= offset)
  if (step === undefined) return []
  const agreed = c.history.findLast((event) => event.action === 'accept')?.at ?? ''
  const at = new Date(due + step * day).toISOString()
  return [
    {
      id: c.id + ':due:' + c.terms.due + ':' + step,
      kind: 'due',
      at: at > agreed ? at : agreed,
      collabId: c.id,
      inDays: Math.max(-1, 0 - left),
    },
  ]
}

function callNotices(me: Profile, briefs: Brief[], collabs: Collab[], joined: string): Draft[] {
  if (me.role !== 'creator') return []
  const crafts = new Set(me.categories.map((name) => name.toLowerCase()))
  const applied = new Set(collabs.map((c) => c.briefId))
  const since = new Date(Date.now() - callWindow).toISOString()
  return briefs
    .filter(
      (b) =>
        b.open &&
        b.ownerId !== me.id &&
        !applied.has(b.id) &&
        b.createdAt > since &&
        b.createdAt >= joined &&
        crafts.has(b.category.toLowerCase()),
    )
    .map((b) => ({ id: 'call:' + b.id, kind: 'call', at: b.createdAt, briefId: b.id, actorId: b.ownerId }))
}

type Sources = {
  me: Profile
  collabs: Collab[]
  briefs: Brief[]
  connections: SocialConnection[]
  check?: { id: string; status: string; decidedAt?: string }
  cases?: { id: string; resolvedAt?: string }[]
}

export function notices(store: Store, from: Sources): { notices: Notice[]; noticePrefs: NoticePrefs } {
  const { me, collabs, briefs, connections } = from
  const state = stateOf(store, me.id)
  const seen = new Map(
    store
      .all<{ collab: string; version: number }>('SELECT collab,version FROM seen WHERE person=?', me.id)
      .map((row) => [row.collab, row.version]),
  )
  const joined = store.one<{ at: string }>('SELECT created_at at FROM people WHERE id=?', me.id)?.at ?? ''
  const soon = Date.now() + 3 * day
  const drafts: Draft[] = [
    ...collabs.flatMap((c): Draft[] => {
      if (c.closedByOperator)
        return [{ id: c.id + ':closed', kind: 'closed', at: c.updatedAt, collabId: c.id, version: c.version }]
      if (c.blocked) return []
      const { payment } = c
      return [
        ...projectNotices(c, me.id, seen.get(c.id) ?? 0),
        ...toolNotices(c, me.id),
        ...(state.reminders ? reminder(c, me.id) : []),
        ...(payment && ['settled', 'refunded', 'partially_refunded', 'disputed'].includes(payment.status)
          ? [
              {
                id: c.id + ':payment:' + payment.status,
                kind: 'payment' as const,
                at: payment.updatedAt,
                collabId: c.id,
                payment: payment.status,
              },
            ]
          : []),
      ]
    }),
    ...(state.calls ? callNotices(me, briefs, collabs, joined) : []),
    ...connections
      .filter((link) => Date.parse(link.expiresAt) <= soon)
      .map((link) => ({
        id: 'link:' + link.id,
        kind: 'link' as const,
        at: new Date(Date.parse(link.expiresAt) - 3 * day).toISOString(),
        provider: link.provider,
      })),
    ...(from.check?.decidedAt && from.check.status !== 'pending'
      ? [{ id: from.check.id + ':' + from.check.status, kind: 'check' as const, at: from.check.decidedAt }]
      : []),
    ...(from.cases ?? []).flatMap((item) =>
      item.resolvedAt ? [{ id: item.id, kind: 'support' as const, at: item.resolvedAt }] : [],
    ),
  ]
  return {
    notices: drafts
      .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
      .slice(0, most)
      .map(({ version, ...item }) => ({
        ...item,
        read:
          item.at <= state.read_to ||
          (version !== undefined && version <= (seen.get(item.collabId ?? '') ?? 0)),
      })),
    noticePrefs: { calls: Boolean(state.calls), reminders: Boolean(state.reminders) },
  }
}

const place = z.strictObject({ through: z.iso.datetime({ precision: 3 }) })
export function readNotices(store: Store, id: string, input: unknown) {
  const { through } = place.parse(input)
  check(Date.parse(through) <= Date.now(), 'Choose a time that has passed.')
  store.run(
    `INSERT INTO notice_state(person,read_to) VALUES(?,?)
    ON CONFLICT(person) DO UPDATE SET read_to=max(read_to,excluded.read_to)`,
    id,
    through,
  )
}

const prefs = z.strictObject({ calls: z.boolean(), reminders: z.boolean() })
export function setNoticePrefs(store: Store, id: string, input: unknown) {
  const { calls, reminders } = prefs.parse(input)
  store.run(
    `INSERT INTO notice_state(person,calls,reminders) VALUES(?,?,?)
    ON CONFLICT(person) DO UPDATE SET calls=excluded.calls,reminders=excluded.reminders`,
    id,
    Number(calls),
    Number(reminders),
  )
}
