import type { Collab, HistoryItem, Review, Stage, Terms } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { check, conflict, missing } from '../errors.ts'
import { indiaToday, packTerms, unpackTerms } from '../terms.ts'

export type RecordState = Omit<Collab, 'history' | 'unread' | 'blocked'>
type Persisted = ReturnType<typeof packTerms>
type Current = Pick<
  RecordState,
  'proposerId' | 'makerId' | 'cashReceived' | 'perkReceived' | 'revisionsUsed' | 'cancelBy'
> & { terms: Persisted }
type StoredEvent = { text?: string; url?: string; stars?: number; terms?: Persisted }
type CollabRow = {
  id: string
  sender: string
  recipient: string
  brief: string | null
  title: string
  version: number
  updated_at: string
  stage: Stage
  payload: string
  seen?: number
  closed?: number
}
type EventRow = { collab: string; actor: string; at: string; action: HistoryItem['action']; payload: string }

export function other(record: RecordState, id: string) {
  return record.senderId === id ? record.recipientId : record.senderId
}

function payload(state: RecordState) {
  const { proposerId, makerId, terms, cashReceived, perkReceived, revisionsUsed, cancelBy } = state
  return JSON.stringify({
    proposerId,
    makerId,
    terms: packTerms(terms),
    cashReceived,
    perkReceived,
    revisionsUsed,
    cancelBy,
  })
}

function decode(row: CollabRow): RecordState {
  const data = JSON.parse(row.payload) as Current
  return {
    ...data,
    terms: unpackTerms(data.terms),
    id: row.id,
    senderId: row.sender,
    recipientId: row.recipient,
    briefId: row.brief,
    title: row.title,
    version: row.version,
    updatedAt: row.updated_at,
    stage: row.stage,
  }
}

export function getRecord(store: Store, id: string, participant: string) {
  const row = store.one<CollabRow>(
    'SELECT * FROM collabs WHERE id=? AND (sender=? OR recipient=?)',
    id,
    participant,
    participant,
  )
  missing(row, 'Collaboration')
  return decode(row)
}

function appendEvent(store: Store, state: RecordState, event: HistoryItem) {
  const { action, actorId, at, terms, ...details } = event
  const stored = terms ? { ...details, terms: packTerms(terms) } : details
  store.run(
    'INSERT INTO events VALUES(?,?,?,?,?,?)',
    state.id,
    state.version,
    actorId,
    at,
    action,
    JSON.stringify(stored),
  )
  markRead(store, actorId, state.id, state.version)
}

export function addRecord(store: Store, state: RecordState, message: string) {
  store.run(
    'INSERT INTO collabs VALUES(?,?,?,?,?,?,?,?,?)',
    state.id,
    state.senderId,
    state.recipientId,
    state.briefId,
    state.title,
    state.version,
    state.updatedAt,
    state.stage,
    payload(state),
  )
  appendEvent(store, state, {
    action: 'propose',
    actorId: state.senderId,
    at: state.updatedAt,
    terms: state.terms,
    text: message,
  })
}

export function stale(): never {
  return conflict('This collaboration changed. Review the latest version and try again.')
}

export function recordChange(store: Store, state: RecordState, event: HistoryItem) {
  const updated = store.run(
    'UPDATE collabs SET payload=?,stage=?,version=?,updated_at=? WHERE id=? AND version=?',
    payload(state),
    state.stage,
    state.version,
    state.updatedAt,
    state.id,
    state.version - 1,
  )
  if (!updated.changes) stale()
  appendEvent(store, state, event)
}

export function markRead(store: Store, owner: string, collab: string, version: number) {
  const row = getRecord(store, collab, owner)
  check(version > 0 && version <= row.version, 'This version does not exist.')
  store.run(
    `INSERT INTO seen VALUES(?,?,?) ON CONFLICT(person,collab)
    DO UPDATE SET version=max(seen.version,excluded.version)`,
    owner,
    collab,
    version,
  )
}

/** Reviews open together, or two weeks after the first one. Calendar days keep cached reads honest. */
export const reviewDays = 14
export const reviewIsOpen = (at: string, both: boolean) =>
  both || indiaToday() >= indiaToday(Date.parse(at) + reviewDays * 86_400_000)

/** The reader learns that a review is waiting, never what it says. */
function sealTheirs(history: HistoryItem[], me: string): HistoryItem[] {
  const both = history.filter((h) => h.action === 'review').length > 1
  return history.map((h) =>
    h.action !== 'review' || h.actorId === me || reviewIsOpen(h.at, both)
      ? h
      : { action: h.action, actorId: h.actorId, at: h.at, sealed: true },
  )
}

function toEvent(row: EventRow): HistoryItem {
  const { terms, ...data } = JSON.parse(row.payload) as StoredEvent
  const detail: { terms?: Terms } = terms ? { terms: unpackTerms(terms) } : {}
  return { action: row.action, actorId: row.actor, at: row.at, ...data, ...detail }
}

export function inbox(store: Store, me: string, hidden: Set<string>): Collab[] {
  const rows = store.all<CollabRow>(
    `SELECT c.*,s.version AS seen,
      EXISTS(SELECT 1 FROM operator_closures o WHERE o.collab=c.id) AS closed
      FROM collabs c LEFT JOIN seen s ON
    c.id=s.collab AND s.person=? WHERE c.sender=? OR c.recipient=? ORDER BY c.updated_at DESC, c.rowid DESC`,
    me,
    me,
    me,
  )
  const events = store.all<EventRow>(
    `SELECT e.* FROM collabs c JOIN events e ON c.id=e.collab
    WHERE c.sender=? OR c.recipient=? ORDER BY e.collab,e.version`,
    me,
    me,
  )
  const byId = Map.groupBy(events, (event) => event.collab)
  return rows.map((row) => {
    const base = decode(row)
    return {
      ...base,
      history: sealTheirs((byId.get(row.id) ?? []).map(toEvent), me),
      unread: row.version > (row.seen ?? 0),
      ...(row.closed ? { closedByOperator: true } : {}),
      blocked: hidden.has(other(base, me)),
    }
  })
}

export function reviews(store: Store): Review[] {
  const rows = store.all<EventRow & { target: string }>(`SELECT e.*,
    CASE WHEN c.sender=e.actor THEN c.recipient ELSE c.sender END AS target
    FROM events e JOIN collabs c ON e.collab=c.id WHERE e.action='review' ORDER BY e.at DESC`)
  const written = Map.groupBy(rows, (row) => row.collab)
  const open = rows.filter((row) => reviewIsOpen(row.at, written.get(row.collab)!.length > 1))
  return open.map((row) => {
    const { text, stars } = toEvent(row)
    return {
      id: row.collab + '-' + row.actor,
      authorId: row.actor,
      profileId: row.target,
      text: text!,
      stars: stars!,
      at: row.at,
    }
  })
}
