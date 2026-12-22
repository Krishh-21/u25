import type { Store } from './store.ts'
import { now } from './store.ts'
import { resolveReport } from './operations.ts'
import { check, missing } from '../errors.ts'
import { invalidateCheck } from '../trust/checks.ts'
import { forgetSocial } from '../social/links.ts'
import { disconnectPayout, finalFeeException } from '../payments/access.ts'

export function invalidateIdentity(store: Store, id: string) {
  invalidateCheck(store, id)
  disconnectPayout(store, id)
}

export function isRestricted(store: Store, id: string) {
  return Boolean(
    store.one(
      `SELECT 1 FROM restrictions WHERE person=? AND reinstated_at IS NULL
    UNION ALL SELECT 1 FROM closed_members WHERE person=?`,
      id,
      id,
    ),
  )
}

export function restrictions(store: Store) {
  return store.all<{
    report: string
    target: string
    since: string
  }>(`SELECT r.report,p.handle target,r.restricted_at since
    FROM restrictions r JOIN people p ON p.id=r.person WHERE r.reinstated_at IS NULL ORDER BY r.restricted_at`)
}

/** Only the local operator can invoke this. One report must identify the affected person. */
export function restrict(store: Store, report: string) {
  store.transaction(() => {
    const row = store.one<{ id: string; demo: number }>(
      `SELECT p.id,p.demo FROM reports r JOIN people p ON r.target=p.id
      WHERE r.id=? AND r.resolved_at IS NULL`,
      report,
    )
    missing(row, 'Open report')
    check(!row.demo, 'Sample accounts cannot be restricted.')
    check(!isRestricted(store, row.id), 'This member is already restricted.')
    store.run('INSERT INTO restrictions (report,person,restricted_at) VALUES(?,?,?)', report, row.id, now())
    store.run('DELETE FROM sessions WHERE person=?', row.id)
    forgetSocial(store, row.id)
    invalidateIdentity(store, row.id)
    // Unpublish their portfolio and all associated briefs, images and public reviews in the same transaction.
    store.run("UPDATE people SET fields=json_set(fields,'$.published',json('false')) WHERE id=?", row.id)
    resolveReport(store, report)
  })
}

export function reinstate(store: Store, report: string) {
  const result = store.run(
    'UPDATE restrictions SET reinstated_at=? WHERE report=? AND reinstated_at IS NULL',
    now(),
    report,
  )
  check(result.changes === 1, 'No current restriction for this report.')
}

type Activity = {
  kind: 'peer' | 'brand'
  source: 'direct' | 'brief'
  mode: string
  proposed: number
  answered: number
  accepted: number
  completed: number
  cancelled: number
  awaitingReceipt: number
}

/** Lifetime counts. Do not measure a response by the sender's own withdrawal or a read acknowledgement. */
export function statistics(store: Store) {
  const members = store.one<{ creators: number; brands: number }>(`SELECT
    count(*) FILTER(WHERE role='creator') creators, count(*) FILTER(WHERE role='brand') brands FROM people
    WHERE id NOT IN (SELECT person FROM closed_members)`)
  const activity = store.all<Activity>(`WITH deals AS (
    SELECT c.id,c.stage,CASE WHEN a.role='brand' OR b.role='brand' THEN 'brand' ELSE 'peer' END kind,
      CASE WHEN c.brief IS NULL THEN 'direct' ELSE 'brief' END source,
      json_extract(c.payload,'$.terms.mode') mode,
      json_extract(c.payload,'$.cashReceived') received,
      EXISTS(SELECT 1 FROM payments WHERE payments.collab=c.id AND (${finalFeeException})) feeClosed,
      EXISTS(SELECT 1 FROM events e WHERE e.collab=c.id AND e.actor=c.recipient) answered,
      EXISTS(SELECT 1 FROM events e WHERE e.collab=c.id AND e.action='accept') accepted
    FROM collabs c JOIN people a ON c.sender=a.id JOIN people b ON c.recipient=b.id
    )
    SELECT kind,source,mode,count(*) proposed,sum(answered) answered,sum(accepted) accepted,
      sum(stage='completed') completed,sum(stage='cancelled') cancelled,
      sum(stage='completed' AND mode IN ('paid','mixed') AND received=0 AND NOT feeClosed) awaitingReceipt
    FROM deals GROUP BY kind,source,mode ORDER BY kind,source,mode`)
  const totals = store.one<{ opportunities: number; openReports: number; restricted: number }>(`SELECT
    (SELECT count(*) FROM briefs) opportunities,
    (SELECT count(*) FROM reports WHERE resolved_at IS NULL) openReports,
    (SELECT count(*) FROM restrictions WHERE reinstated_at IS NULL) restricted`)
  return { members, ...totals, activity }
}
