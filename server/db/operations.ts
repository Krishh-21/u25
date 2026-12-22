import type { Store } from './store.ts'
import { now } from './store.ts'
import { check } from '../errors.ts'

export { backupTo } from './backup.ts'

type Report = {
  id: string
  author: string
  target: string
  reason: string
  collab: string | null
  created_at: string
}

export function reviewReports(store: Store) {
  return store.all<Report>(`SELECT r.id,a.handle author,b.handle target,r.reason,r.collab,r.created_at
    FROM reports r JOIN people a ON a.id=r.author JOIN people b ON b.id=r.target
    WHERE r.resolved_at IS NULL ORDER BY r.created_at`)
}

export function resolveReport(store: Store, id: string) {
  const result = store.run('UPDATE reports SET resolved_at=? WHERE id=? AND resolved_at IS NULL', now(), id)
  check(result.changes === 1, 'This report is unavailable or was already resolved.')
}

export function inspectDatabase(store: Store) {
  const integrity = store.one<{ quick_check: string }>('PRAGMA quick_check')?.quick_check === 'ok'
  const counts = store.one<{ people: number; briefs: number; collabs: number }>(`SELECT
    (SELECT count(*) FROM people) people,(SELECT count(*) FROM briefs) briefs,
    (SELECT count(*) FROM collabs) collabs`)
  return { ok: integrity && !store.one('PRAGMA foreign_key_check'), ...counts }
}

export function removeOrphans(store: Store) {
  const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString()
  const removed = store.run(
    `WITH used AS (
    SELECT json_extract(fields,'$.avatar') AS url FROM people
    UNION SELECT json_extract(item.value,'$.image') FROM people,json_each(fields,'$.portfolio') item
    UNION SELECT json_extract(body,'$.image') FROM briefs
  )
  DELETE FROM media WHERE created_at < ?
    AND NOT EXISTS (SELECT 1 FROM used WHERE url='/api/v1/media/' || media.id)`,
    cutoff,
  )
  return removed.changes
}
