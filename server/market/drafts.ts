import { z } from 'zod'
import type { Draft, DraftNote } from '../../shared/contracts.ts'
import { identifier, now } from '../db/store.ts'
import type { Store } from '../db/store.ts'
import { check, conflict, missing } from '../errors.ts'
import { checkImage, imagePath, oid, person, webLink } from '../people/profiles.ts'
import { getRecord, other } from './history.ts'
import { isBlocked } from './safety.ts'

const percent = z.number().min(0).max(100)
const draftInput = z
  .strictObject({
    title: z.string().trim().min(1).max(80),
    image: imagePath,
    url: z.union([z.literal(''), webLink]),
  })
  .refine((d) => Boolean(d.image) !== Boolean(d.url), 'Add one image or one link.')
const noteInput = z
  .strictObject({
    text: z.string().trim().min(1).max(600),
    x: percent.optional(),
    y: percent.optional(),
    seconds: z.number().int().min(0).max(86_400).optional(),
  })
  .refine((n) => (n.x === undefined) === (n.y === undefined), 'Choose a spot on the image.')
const doneInput = z.strictObject({ done: z.boolean() })
type DraftRow = {
  id: string
  collab: string
  author: string
  title: string
  image: string
  url: string
  created_at: string
}
type NoteRow = {
  id: string
  draft: string
  author: string
  at: string
  text: string
  x: number | null
  y: number | null
  seconds: number | null
  done: number
}

/** Feedback belongs to work in progress. Afterwards both can still read it. */
function openWork(store: Store, me: string, collab: string) {
  const record = getRecord(store, collab, me)
  check(!isBlocked(store, me, other(record, me)), 'This conversation is blocked.', 403, 'FORBIDDEN')
  if (!['active', 'submitted'].includes(record.stage)) conflict('Drafts close when the project does.')
  return record
}

function draftFor(store: Store, me: string, id: string) {
  const row = store.one<DraftRow>('SELECT * FROM drafts WHERE id=?', id)
  missing(row, 'Draft')
  openWork(store, me, row.collab)
  return row
}

export function shareDraft(store: Store, me: string, collab: string, value: unknown) {
  const input = draftInput.parse(value)
  const record = openWork(store, me, collab)
  check(record.makerId === me, 'Only the person making the work can share a draft.', 403, 'FORBIDDEN')
  check(record.terms.mode !== 'gift', 'No work is required for a gift.')
  checkImage(store, person(store, me), input.image)
  const total = store.one<{ n: number }>('SELECT count(*) n FROM drafts WHERE collab=?', collab)!.n
  check(total < 20, 'This project has reached its limit of 20 drafts.', 409, 'LIMIT')
  const id = identifier('d')
  store.run(
    'INSERT INTO drafts VALUES(?,?,?,?,?,?,?)',
    id,
    collab,
    me,
    input.title,
    input.image,
    input.url,
    now(),
  )
  return id
}

export function addNote(store: Store, me: string, draft: string, value: unknown) {
  const { text, x, y, seconds } = noteInput.parse(value)
  const row = draftFor(store, me, draft)
  check(row.image ? seconds === undefined : x === undefined, 'That kind of note does not fit this draft.')
  const total = store.one<{ n: number }>('SELECT count(*) n FROM draft_notes WHERE draft=?', draft)!.n
  check(total < 100, 'This draft has reached its limit of 100 notes.', 409, 'LIMIT')
  const id = identifier('n')
  store.run(
    'INSERT INTO draft_notes(id,draft,author,at,text,x,y,seconds) VALUES(?,?,?,?,?,?,?,?)',
    id,
    draft,
    me,
    now(),
    text,
    x ?? null,
    y ?? null,
    seconds ?? null,
  )
  return id
}

export function settleNote(store: Store, me: string, id: string, value: unknown) {
  const { done } = doneInput.parse(value)
  const note = store.one<NoteRow>('SELECT * FROM draft_notes WHERE id=?', oid.parse(id))
  missing(note, 'Note')
  draftFor(store, me, note.draft)
  store.run('UPDATE draft_notes SET done=? WHERE id=?', Number(done), id)
}

function toNote({ id, author, at, text, x, y, seconds, done }: NoteRow): DraftNote {
  return {
    id,
    authorId: author,
    at,
    text,
    done: Boolean(done),
    ...(x !== null && y !== null && { x, y }),
    ...(seconds !== null && { seconds }),
  }
}

export function draftsFor(store: Store, me: string): Map<string, Draft[]> {
  const mine = 'JOIN collabs c ON c.id=d.collab WHERE c.sender=? OR c.recipient=?'
  const notes = Map.groupBy(
    store.all<NoteRow>(
      `SELECT n.* FROM draft_notes n JOIN drafts d ON d.id=n.draft ${mine} ORDER BY n.at,n.rowid`,
      me,
      me,
    ),
    (note) => note.draft,
  )
  const rows = store.all<DraftRow>(`SELECT d.* FROM drafts d ${mine} ORDER BY d.created_at,d.rowid`, me, me)
  const byCollab = Map.groupBy(rows, (row) => row.collab)
  return new Map(
    Array.from(byCollab, ([collab, list]) => [
      collab,
      list.map(({ id, author, title, image, url, created_at }) => ({
        id,
        authorId: author,
        title,
        image,
        url,
        createdAt: created_at,
        notes: (notes.get(id) ?? []).map(toNote),
      })),
    ]),
  )
}

/** A draft image is for the two people on the project, whatever else the profile shows. */
export function mayViewDraft(store: Store, viewer: string | undefined, image: string) {
  return (
    !!viewer &&
    Boolean(
      store.one(
        `SELECT 1 FROM drafts d JOIN collabs c ON c.id=d.collab
        WHERE d.image=? AND (c.sender=? OR c.recipient=?)`,
        image,
        viewer,
        viewer,
      ),
    )
  )
}
