import { backup, DatabaseSync } from 'node:sqlite'
import type { SQLInputValue } from 'node:sqlite'
import { closeSync, existsSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { schema, recoverySchema, moderationSchema } from './schema.ts'
import { securitySchema } from './security.ts'
import { trustSchema } from '../trust/schema.ts'
import { paymentSchema } from '../payments/schema.ts'

import { socialSchema } from '../social/schema.ts'
import { noticeSchema } from '../market/notices.ts'
import { toolSchema } from '../market/tools.ts'

export const schemaVersion = 7
export const backupApplicationId = 0x46464231
export const instanceSchema = 'CREATE TABLE IF NOT EXISTS instance (mode TEXT NOT NULL UNIQUE) STRICT'

export function safeWal(version = process.versions.sqlite ?? '') {
  const [major, minor, patch] = version.split('.').map(Number)
  return major > 3 || (major === 3 && (minor > 51 || (minor === 51 && patch >= 3)))
}

export const now = () => new Date().toISOString()
export const identifier = (prefix: string) => prefix + '_' + randomUUID()

/** A transaction never crosses an await. SQLite serializes writers, including across processes. */
export function openStore(path: string, demo?: boolean) {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    if (!existsSync(path)) closeSync(openSync(path, 'wx', 0o600))
  }
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true })
  const one = <T>(query: string, ...values: SQLInputValue[]) =>
    db.prepare(query).get(...values) as T | undefined
  const all = <T>(query: string, ...values: SQLInputValue[]) => db.prepare(query).all(...values) as T[]
  let revision = 0
  const run = (query: string, ...values: SQLInputValue[]) => {
    const result = db.prepare(query).run(...values)
    // Mail and throttling must not reveal account existence through changes to the public catalog.
    if (
      result.changes &&
      !/^\s*(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:auth_limits|sessions|migration_proofs|email_challenges|mail_outbox|social_grants|social_claims|alerts)\b/i.test(
        query,
      )
    )
      revision++
    return result
  }
  const transaction = <T>(fn: () => T) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const store = {
    one,
    all,
    run,
    transaction,
    revision: () => [revision, one<{ data_version: number }>('PRAGMA data_version')!.data_version],
    backup: (path: string) => backup(db, path),
    close: () => db.close(),
  }
  try {
    if (one<{ application_id: number }>('PRAGMA application_id')!.application_id !== 0) {
      throw new Error('Use the restore command on a backup. Select a writable Featfolk database.')
    }
    db.exec(
      'PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;',
    )
    db.exec(safeWal() ? 'PRAGMA journal_mode=WAL' : 'PRAGMA journal_mode=DELETE')
    transaction(() => {
      const version = one<{ user_version: number }>('PRAGMA user_version')!.user_version
      if (version > schemaVersion) throw new Error('A newer Featfolk version is required for this database.')
      if (version < 1) db.exec(schema)
      // Reject an incompatible launch inside the migration transaction. A rejected launch
      // must leave the original file readable by its previous application version.
      if (demo !== undefined) assignMode(store, demo)
      if (version < 2) db.exec(recoverySchema)
      if (version < 3) db.exec(moderationSchema)
      if (version < 4) {
        db.exec(securitySchema)
        db.exec(trustSchema)
        db.exec(paymentSchema)
      }
      if (version < 5) {
        db.exec(socialSchema)
      }
      if (version < 6) {
        db.exec(noticeSchema)
      }
      if (version < 7) {
        db.exec(toolSchema)
        db.exec('PRAGMA user_version=7')
      }
    })
  } catch (error) {
    db.close()
    throw error
  }
  return store
}

export type Store = ReturnType<typeof openStore>

/** Never attach shared demonstration personas to member data, including on custom paths. */
export function bindMode(store: Store, demo: boolean) {
  store.transaction(() => assignMode(store, demo))
}

function assignMode(store: Store, demo: boolean) {
  const mode = demo ? 'demo' : 'member'
  store.run(instanceSchema)
  const existing = store.one<{ mode: string }>('SELECT mode FROM instance')
  const prior = store.one<{ demo: number }>('SELECT MAX(demo) AS demo FROM people')
  const mismatch = existing ? existing.mode !== mode : prior?.demo != null && Boolean(prior.demo) !== demo
  if (mismatch) throw new Error('Database mode differs from the selected mode. Choose a separate database.')
  if (!existing) store.run('INSERT INTO instance VALUES(?)', mode)
}
