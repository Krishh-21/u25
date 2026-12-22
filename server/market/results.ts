import { z } from 'zod'
import type { PostResult } from '../../shared/contracts.ts'
import { identifier, now } from '../db/store.ts'
import type { Store } from '../db/store.ts'
import { check, conflict, missing } from '../errors.ts'
import { webLink } from '../people/profiles.ts'
import type { VideoFigures } from '../social/types.ts'
import { getRecord, other } from './history.ts'
import { isBlocked } from './safety.ts'

const figure = z.number().int().min(0).max(1_000_000_000_000)
const input = z.strictObject({
  url: webLink,
  views: figure,
  likes: figure.optional(),
  comments: figure.optional(),
})
type Row = {
  id: string
  collab: string
  url: string
  views: number | null
  likes: number | null
  comments: number | null
  saved_at: string
  checked_at: number | null
}

/** YouTube figures may be kept for 30 days without a fresh check. */
const keep = 28 * 86_400_000

function makerOf(store: Store, me: string, collab: string) {
  const record = getRecord(store, collab, me)
  check(record.makerId === me, 'Only the person who posted can add results.', 403, 'FORBIDDEN')
  check(!isBlocked(store, me, other(record, me)), 'This conversation is blocked.', 403, 'FORBIDDEN')
  check(record.terms.mode !== 'gift', 'No post is expected for a gift.')
  if (!['submitted', 'completed'].includes(record.stage)) conflict('Add results once the work is shared.')
}

export function addResult(store: Store, me: string, collab: string, value: unknown) {
  const { url, views, likes, comments } = input.parse(value)
  makerOf(store, me, collab)
  const total = store.one<{ n: number }>(
    'SELECT count(*) n FROM post_results WHERE collab=? AND url!=?',
    collab,
    url,
  )!.n
  check(total < 10, 'This project has reached its limit of 10 posts.', 409, 'LIMIT')
  store.run(
    `INSERT INTO post_results(id,collab,url,views,likes,comments,saved_at) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(collab,url) DO UPDATE SET views=excluded.views,likes=excluded.likes,
    comments=excluded.comments,saved_at=excluded.saved_at,checked_at=NULL`,
    identifier('post'),
    collab,
    url,
    views,
    likes ?? null,
    comments ?? null,
    now(),
  )
}

function resultFor(store: Store, me: string, id: string) {
  const row = store.one<Row>('SELECT * FROM post_results WHERE id=?', id)
  missing(row, 'Result')
  makerOf(store, me, row.collab)
  return row
}

export function removeResult(store: Store, me: string, id: string) {
  resultFor(store, me, id)
  store.run('DELETE FROM post_results WHERE id=?', id)
}

/** The video a public YouTube link points at. */
export function videoId(link: string) {
  const url = new URL(link)
  const host = url.hostname.replace(/^(www|m)\./, '')
  const id =
    host === 'youtu.be'
      ? url.pathname.slice(1)
      : host === 'youtube.com'
        ? (url.searchParams.get('v') ?? /^\/shorts\/([^/]+)/.exec(url.pathname)?.[1])
        : undefined
  return id && /^[\w-]{11}$/.test(id) ? id : undefined
}

export function videoFor(store: Store, me: string, id: string) {
  const video = videoId(resultFor(store, me, id).url)
  check(video, 'Only YouTube links can be checked.')
  return video
}

export function saveFigures(store: Store, me: string, id: string, figures: VideoFigures) {
  resultFor(store, me, id)
  store.run(
    'UPDATE post_results SET views=?,likes=?,comments=?,saved_at=?,checked_at=? WHERE id=?',
    figures.views,
    figures.likes ?? null,
    figures.comments ?? null,
    now(),
    Date.now(),
    id,
  )
}

/** Drop figures read from YouTube once they are old, or once their owner has disconnected the channel. */
export function forgetFigures(store: Store) {
  const stale = `checked_at IS NOT NULL AND (checked_at<=? OR NOT EXISTS (
    SELECT 1 FROM collabs c JOIN social_links l ON l.person=json_extract(c.payload,'$.makerId')
    WHERE c.id=post_results.collab AND l.provider='youtube' AND l.practice=0 AND l.expires>?))`
  const at = [Date.now() - keep, Date.now()]
  if (!store.one(`SELECT 1 FROM post_results WHERE ${stale} LIMIT 1`, ...at)) return
  store.run(
    `UPDATE post_results SET views=NULL,likes=NULL,comments=NULL,checked_at=NULL WHERE ${stale}`,
    ...at,
  )
}

export function resultsFor(store: Store, me: string): Map<string, PostResult[]> {
  const rows = store.all<Row>(
    `SELECT r.* FROM post_results r JOIN collabs c ON c.id=r.collab
    WHERE c.sender=? OR c.recipient=? ORDER BY r.rowid`,
    me,
    me,
  )
  const lists = new Map<string, PostResult[]>()
  for (const { id, collab, url, views, likes, comments, saved_at, checked_at } of rows) {
    const item: PostResult = {
      id,
      url,
      savedAt: saved_at,
      checked: checked_at !== null,
      ...(views !== null && { views }),
      ...(likes !== null && { likes }),
      ...(comments !== null && { comments }),
    }
    lists.set(collab, [...(lists.get(collab) ?? []), item])
  }
  return lists
}
