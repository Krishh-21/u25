import { existsSync } from 'node:fs'
import { openStore, schemaVersion } from './store.ts'
import { restrict, reinstate, restrictions, statistics } from './moderation.ts'
import { removeOrphans, resolveReport, reviewReports } from './operations.ts'
import { trustCommand } from '../trust/index.ts'
import { disconnectPayout, paymentCommand, assertPaymentMode } from '../payments/index.ts'
import { inspectSource, backupDatabase, restoreDatabase } from './backup.ts'
import { assertSite, backupPath, initialize, storagePath } from './preflight.ts'
import type { Storage } from './preflight.ts'
import { expireMail, mailStats } from '../people/mail.ts'
import { preflight } from '../launch/preflight.ts'
import { attention } from '../payments/access.ts'
import { expireLinks } from '../social/links.ts'

/** Operators select a private disk locally. No browser role has access to these commands. */
export async function runOperation(config: Storage, [command, ...args]: string[]) {
  const { database, demo = false } = config
  const [id] = args
  if (command === 'preflight' && !args.length) return preflight(config)
  if (command === 'init' && !args.length) return initialize(config)
  storagePath(config)
  if (command === 'restore') {
    if (!id || args.length !== 1) throw new Error('Supply one absolute path to the source backup.')
    return 'Restored database at ' + (await restoreDatabase(storagePath(config, id), database, demo))
  }
  if (!existsSync(database))
    throw new Error('No database at this path. Check the selected environment or start the app first.')
  if (command === 'backup') {
    if (args.length > 1) throw new Error('Choose one absolute destination path.')
    const destination = id ? storagePath(config, id) : backupPath(config)
    return 'Backup saved at ' + (await backupDatabase(database, destination, demo))
  }
  const source = inspectSource(database, demo, command === 'check')
  if (command === 'check') return source.summary
  if (source.version !== schemaVersion)
    throw new Error('Start the current version to upgrade this database after a backup.')
  assertSite(config, source.protectedOrigin)
  const store = openStore(database, demo)
  try {
    switch (command) {
      case 'trust':
        return trustCommand(store, args, disconnectPayout)
      case 'payments':
        if (config.launch) assertPaymentMode(store, config.launch.site.payments)
        return await paymentCommand(store, args, config.launch?.gateway)
      case 'reports':
        return reviewReports(store)
      case 'status':
        return {
          schema: source.version,
          protected: Boolean(source.protectedOrigin),
          mail: mailStats(store),
          social: store.one<{ links: number; revocations: number; overdue: number }>(
            `SELECT
            (SELECT count(*) FROM social_links WHERE expires>?) links,
            (SELECT count(*) FROM social_grants g WHERE g.due<=? AND NOT EXISTS
              (SELECT 1 FROM social_links l WHERE l.grant_id=g.id)) revocations,
            (SELECT count(*) FROM social_grants g JOIN social_links l ON l.grant_id=g.id WHERE g.due<=?) overdue`,
            Date.now(),
            Date.now(),
            Date.now(),
          ),
          paymentReview: attention(store).length,
          ...store.one<{ support: number; checks: number; reports: number }>(`SELECT
            (SELECT count(*) FROM support_cases WHERE resolved_at IS NULL) support,
            (SELECT count(*) FROM profile_checks WHERE status='pending') checks,
            (SELECT count(*) FROM reports WHERE resolved_at IS NULL) reports`),
        }
      case 'stats':
        return statistics(store)
      case 'restrictions':
        return restrictions(store)
      case 'restrict':
        if (!id || args.length !== 1) throw new Error('Supply the reviewed open report ID after restrict.')
        restrict(store, id)
        return 'Account restricted, public listings hidden and sessions revoked.'
      case 'reinstate':
        if (!id || args.length !== 1) throw new Error('Supply the original report ID after reinstate.')
        reinstate(store, id)
        return 'Access restored. The member can choose to publish again.'
      case 'resolve':
        if (!id || args.length !== 1) throw new Error('Supply a report ID after resolve.')
        resolveReport(store, id)
        return 'Report marked as reviewed and resolved.'
      case 'cleanup':
        expireMail(store)
        expireLinks(store)
        store.run('DELETE FROM social_deletions WHERE expires<=?', Date.now())
        store.run('DELETE FROM sessions WHERE expires<=?', Date.now())
        return 'Unused images removed ' + removeOrphans(store)
      default:
        throw new Error(
          'Select preflight, init, check, status, backup, restore, cleanup, stats, reports, resolve, restrict, reinstate, restrictions, trust or payments.',
        )
    }
  } finally {
    store.close()
  }
}
