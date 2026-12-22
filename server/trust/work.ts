import { z } from 'zod'
import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { resolveReport } from '../db/operations.ts'
import { check, missing } from '../errors.ts'
import { isBlocked } from '../market/safety.ts'

type Stage = 'active' | 'submitted'
type Work = {
  id: string
  sender: string
  recipient: string
  version: number
  stage: Stage
  updatedAt: string
  reportedAt: string
}

type Closure = {
  collab: string
  report: string
  priorStage: Stage
  version: number
  closedAt: string
}

const note = z
  .string()
  .trim()
  .min(10)
  .max(1000)
  .refine(
    (value) => /\p{L}/u.test(value) && !/[\p{Bidi_Control}\p{Cc}]/u.test(value),
    'Use a plain text reason.',
  )
const guide = 'See docs/engineering/trust.md.'

function reportedWork(store: Store, report: string): Work {
  check(store.one("SELECT 1 FROM instance WHERE mode='member'"), 'Choose a member database. ' + guide)
  const work = store.one<Work>(
    `SELECT c.id,c.sender,c.recipient,c.version,c.stage,
      c.updated_at updatedAt,r.created_at reportedAt
    FROM reports r JOIN collabs c ON r.collab=c.id
    JOIN people a ON a.id=r.author AND a.demo=0 JOIN people b ON b.id=r.target AND b.demo=0
    WHERE r.id=? AND r.resolved_at IS NULL AND c.stage IN ('active','submitted')
    AND ((r.author=c.sender AND r.target=c.recipient) OR (r.author=c.recipient AND r.target=c.sender))`,
    report,
  )
  missing(work, 'Open report on active or submitted member work')
  check(isBlocked(store, work.sender, work.recipient), 'Contact is active. Use mutual cancellation. ' + guide)
  check(
    work.updatedAt <= work.reportedAt,
    'This collaboration changed after the report. Review a new report. ' + guide,
  )
  return work
}

/** A separate operator action never appears as a message or decision by either member. */
export function closeWork(store: Store, report: string, value: string): string {
  const reason = note.parse(value)
  return store.transaction(() => {
    const work = reportedWork(store, report)
    const at = now()
    const next = work.version + 1
    // The immediate transaction holds the write lock from validation through report resolution.
    store.run(
      `UPDATE collabs SET stage='cancelled',version=?,updated_at=?,
      payload=json_set(payload,'$.cancelBy',NULL) WHERE id=?`,
      next,
      at,
      work.id,
    )
    resolveReport(store, report)
    store.run(
      `INSERT INTO operator_closures(collab,report,prior_stage,version,reason,closed_at)
      VALUES(?,?,?,?,?,?)`,
      work.id,
      report,
      work.stage,
      next,
      reason,
      at,
    )
    return 'Work cancelled by the operator. Contact restrictions and recorded receipts remain in place.'
  })
}

export function closedWork(store: Store): Closure[] {
  return store.all<Closure>(`SELECT collab,report,prior_stage priorStage,version,closed_at closedAt
    FROM operator_closures ORDER BY closed_at DESC,rowid DESC`)
}

export function closureDetail(store: Store, report: string): Closure & { reason: string } {
  const record = store.one<Closure & { reason: string }>(
    `SELECT collab,report,prior_stage priorStage,version,closed_at closedAt,reason
    FROM operator_closures WHERE report=?`,
    report,
  )
  missing(record, 'Operator decision')
  return record
}
