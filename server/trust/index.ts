import type { ProfileCheck, SupportCase } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { oid } from '../people/profiles.ts'
import { decideCheck, latestCheck, listChecks } from './checks.ts'
import type { Disconnect } from './checks.ts'
import { memberCases, openCase, openCases, answerCase } from './support.ts'
import { closeWork, closedWork, closureDetail } from './work.ts'

export { checkedIds, requestCheck, cancelCheck, invalidateCheck } from './checks.ts'
export { support } from './support.ts'
export { closeMember } from './close.ts'

export function trustDetails(store: Store, id: string): { check?: ProfileCheck; cases: SupportCase[] } {
  const check = latestCheck(store, id)
  return { ...(check && { check }), cases: memberCases(store, id) }
}

/** Private operator entry point. No action or review permission is exposed to member sessions. */
export function trustCommand(store: Store, args: string[], disconnect: Disconnect) {
  const [operation, id, value] = args
  if (args.length === 1) {
    if (operation === 'checks') return listChecks(store, 'pending')
    if (operation === 'approvals') return listChecks(store, 'approved')
    if (operation === 'cases') return openCases(store)
    if (operation === 'closed-work') return closedWork(store)
  }
  if (args.length === 2 && operation === 'case') return openCase(store, oid.parse(id))
  if (args.length === 2 && operation === 'closed-work') return closureDetail(store, oid.parse(id))
  if (args.length === 3) {
    if (operation === 'close-work') return closeWork(store, oid.parse(id), value)
    if (operation === 'answer') return answerCase(store, oid.parse(id), value)
    if (operation === 'approve' || operation === 'decline' || operation === 'revoke') {
      return decideCheck(store, operation, oid.parse(id), value, disconnect)
    }
  }
  throw new Error(
    'Use trust checks, approvals, approve <id> <proof>, decline or revoke <id> <note>, cases, case <id>, answer <id> <text>, close-work <report> <reason> or closed-work [report]. See docs/engineering/trust.md.',
  )
}
