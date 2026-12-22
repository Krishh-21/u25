import { randomUUID } from 'node:crypto'
import type { LaunchSite } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { snapshot } from '../market/snapshot.ts'
import type { Mailer } from './mail.ts'

const minute = 60_000
/** Time to notice something on the site first, and the shortest gap between two emails. */
const settle = 10 * minute
const recheck = 5 * minute
const gap = 3 * 60 * minute

/** Off until a member asks. Turning it on never mails about anything already there. */
export function setAlerts(store: Store, person: string, on: boolean) {
  if (!on) store.run('DELETE FROM alerts WHERE person=?', person)
  else
    store.run(
      'INSERT OR IGNORE INTO alerts(person,mailed_to,next_at) VALUES(?,?,?)',
      person,
      new Date().toISOString(),
      Date.now() + recheck,
    )
}
export const alertsOn = (store: Store, person: string) =>
  Boolean(store.one('SELECT 1 FROM alerts WHERE person=?', person))

/** One member per call. The email says how many things are waiting and never what they are or who sent them. */
export async function sendAlert(store: Store, mailer: Mailer, site: LaunchSite, origin?: string) {
  const at = Date.now()
  const row = store.one<{ person: string; mailed_to: string; email: string }>(
    `SELECT a.person,a.mailed_to,p.email FROM alerts a JOIN people p ON p.id=a.person
    JOIN member_security m ON m.person=a.person
    WHERE a.next_at<=? AND NOT EXISTS (SELECT 1 FROM closed_members x WHERE x.person=a.person)
    AND NOT EXISTS (SELECT 1 FROM restrictions r WHERE r.person=a.person AND r.reinstated_at IS NULL)
    ORDER BY a.next_at LIMIT 1`,
    at,
  )
  if (!row) return false
  const waiting = (snapshot(store, row.person, false, site).notices ?? []).filter(
    (notice) => !notice.read && notice.at > row.mailed_to && Date.parse(notice.at) <= at,
  )
  const ready = waiting.some((notice) => Date.parse(notice.at) <= at - settle)
  // Claim the turn before sending. A crash can lose one email but can never repeat it.
  store.run(
    'UPDATE alerts SET mailed_to=?,next_at=? WHERE person=?',
    ready ? new Date(at).toISOString() : row.mailed_to,
    at + (ready ? gap : recheck),
    row.person,
  )
  if (!ready) return false
  await mailer.send({
    id: randomUUID(),
    kind: 'alert',
    email: row.email,
    count: waiting.length,
    ...(origin && { link: origin + '/notifications' }),
  })
  return true
}
