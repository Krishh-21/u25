import {
  closeSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempDisposableSync,
  openSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { noticeSchema } from '../market/notices.ts'
import { toolSchema } from '../market/tools.ts'
import { socialSchema } from '../social/schema.ts'
import { paymentSchema } from '../payments/schema.ts'
import { trustSchema } from '../trust/schema.ts'
import { moderationSchema, recoverySchema, schema } from './schema.ts'
import { securitySchema } from './security.ts'
import { backupApplicationId, instanceSchema, schemaVersion, type Store } from './store.ts'

const transientTables = [
  'sessions',
  'recovery',
  'migration_proofs',
  'email_challenges',
  'mail_outbox',
  'auth_limits',
  'social_links',
  'social_claims',
  'social_deletions',
  'social_grants',
]
const migrations = [
  schema,
  recoverySchema,
  moderationSchema,
  securitySchema + trustSchema + paymentSchema,
  socialSchema,
  noticeSchema,
  toolSchema,
]
type Operation = 'backup' | 'restore'

function schemaEntries(db: DatabaseSync) {
  // Match complete definitions per known table. An older version may have extra transitional
  // tables, but additive unique keys or cascades on its core tables can alter a restore.
  return db
    .prepare(
      `
    WITH definitions AS (
    SELECT s.name AS owner, 'column' AS kind,
      json_array(c.cid,c.name,c.type,c.pk,c."notnull",c.dflt_value,c.hidden) AS detail
    FROM sqlite_schema AS s JOIN pragma_table_xinfo(s.name) AS c WHERE s.type='table'
    UNION ALL
    SELECT s.name, 'index', json_array(i.name,i."unique",i.partial,i.origin,
      (SELECT replace(sql,char(13)||char(10),char(10)) FROM sqlite_schema WHERE type='index' AND name=i.name),
      (SELECT json_group_array(json_array(x.cid,x.name,x."desc",x.coll,x."key") ORDER BY x.seqno)
       FROM pragma_index_xinfo(i.name) AS x))
    FROM sqlite_schema AS s JOIN pragma_index_list(s.name) AS i WHERE s.type='table'
    UNION ALL
    SELECT s.name, 'reference',
      json_array(f.id,f.seq,f."table",f."from",f."to",f.on_update,f.on_delete,f.match)
    FROM sqlite_schema AS s JOIN pragma_foreign_key_list(s.name) AS f WHERE s.type='table'
    )
    SELECT owner, json_group_array(json_array(kind,detail) ORDER BY kind,detail) AS definitions
    FROM definitions GROUP BY owner
  `,
    )
    .all()
    .map((row) => JSON.stringify(row))
}

function checkStructure(db: DatabaseSync, version: number) {
  // A valid SQLite file can still be missing application columns or a uniqueness constraint.
  // Reproduce only the matching historical schema in memory, without opening the source for writes.
  const expected = new DatabaseSync(':memory:')
  try {
    expected.exec(instanceSchema)
    expected.exec(migrations.slice(0, version).join('\n'))
    const actual = new Set(schemaEntries(db))
    if (schemaEntries(expected).some((entry) => !actual.has(entry))) {
      throw new Error('Incomplete Featfolk database schema.')
    }
  } finally {
    expected.close()
  }
}

function checkSchema(db: DatabaseSync, demo: boolean, operation: Operation) {
  const version = Number(db.prepare('PRAGMA user_version').get()!.user_version)
  if (version < 1 || version > schemaVersion || version > migrations.length) {
    throw new Error('Unsupported Featfolk database version.')
  }
  // No supported migration installs triggers. Deleting a credential must not change other tables.
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger' LIMIT 1").get()) {
    throw new Error('Unexpected trigger in the database schema.')
  }
  const tables = new Set(
    db
      .prepare("SELECT lower(name) AS name FROM sqlite_schema WHERE type='table'")
      .all()
      .map((row) => row.name),
  )
  if (!tables.has('instance')) throw new Error('Missing database mode.')
  checkStructure(db, version)
  const modes = db.prepare('SELECT mode FROM instance LIMIT 2').all()
  if (
    modes.length !== 1 ||
    modes[0].mode !== (demo ? 'demo' : 'member') ||
    (!demo && db.prepare('SELECT 1 FROM people WHERE demo <> 0 LIMIT 1').get())
  ) {
    throw new Error('Database mode differs from the selected mode.')
  }
  const marker = db.prepare('PRAGMA application_id').get()!.application_id
  if (operation === 'restore' && marker !== backupApplicationId) {
    throw new Error('Restore requires a scrubbed Featfolk backup.')
  }
  if (operation === 'backup' && marker !== 0)
    throw new Error('Select the original Featfolk database for backup.')
  return { version, tables, transient: transientTables.filter((table) => tables.has(table)) }
}

function checkIntegrity(db: DatabaseSync) {
  if (
    db.prepare('PRAGMA integrity_check(1)').get()?.integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  ) {
    throw new Error('Database integrity check failed.')
  }
}

/** Read the selected database in place without assigning its mode or upgrading it. */
export function inspectSource(
  file: string,
  demo: boolean,
  full = false,
  checkGrant?: (sample: { id: string; sealed: string } | undefined) => void,
) {
  if (!lstatSync(file).isFile()) throw new Error('Choose a regular database file.')
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    const { version, tables } = checkSchema(db, demo, 'backup')
    if (full) checkIntegrity(db)
    if (checkGrant && tables.has('social_grants')) {
      const sample = db.prepare('SELECT id,sealed FROM social_grants LIMIT 1').get()
      checkGrant(sample ? { id: String(sample.id), sealed: String(sample.sealed) } : undefined)
    }
    // Respect a binding left by a partially applied migration before opening for writes.
    const protectedOrigin = tables.has('secure_instance')
      ? db.prepare('SELECT origin FROM secure_instance WHERE id=1').get()?.origin
      : undefined
    const counts = db
      .prepare(
        `SELECT (SELECT count(*) FROM people) people,
      (SELECT count(*) FROM briefs) briefs,(SELECT count(*) FROM collabs) collabs`,
      )
      .get()
    const paymentModes =
      full && tables.has('payments') && tables.has('payout_accounts')
        ? db
            .prepare('SELECT mode FROM payments UNION SELECT mode FROM payout_accounts')
            .all()
            .map((row) => row.mode)
        : []
    return { version, protectedOrigin, paymentModes, summary: { ok: true, ...counts } }
  } finally {
    db.close()
  }
}

function prepareCopy(file: string, demo: boolean, operation: Operation) {
  const copy = new DatabaseSync(file, { enableForeignKeyConstraints: true })
  try {
    copy.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON')
    // Validate the actual snapshot before any deletion could mask a broken foreign key.
    const { transient } = checkSchema(copy, demo, operation)
    checkIntegrity(copy)
    if (copy.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode !== 'delete') {
      throw new Error('Could not create a standalone SQLite file.')
    }
    copy.exec('BEGIN IMMEDIATE')
    if (operation === 'backup') {
      // Table identifiers come exclusively from the constant allowlist above.
      for (const table of transient) copy.exec(`DELETE FROM ${table}`)
    }
    for (const table of transient) {
      if (copy.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) {
        throw new Error('The backup still contains credentials or pending mail.')
      }
    }
    copy.exec(`PRAGMA application_id=${operation === 'backup' ? backupApplicationId : 0}; COMMIT`)
    // Rebuild the snapshot to omit stale material left on pages by earlier deletions.
    if (operation === 'backup') copy.exec('VACUUM')
    checkIntegrity(copy)
  } finally {
    copy.close()
  }
}

export function hasSidecar(path: string) {
  return ['-wal', '-shm', '-journal'].some((suffix) => lstatSync(path + suffix, { throwIfNoEntry: false }))
}

function requireNewPath(destination: string) {
  if (
    lstatSync(destination, { throwIfNoEntry: false }) ||
    hasSidecar(destination) ||
    /-(?:wal|shm|journal)$/i.test(destination)
  ) {
    throw new Error('Choose a new database path without an existing database or SQLite sidecars.')
  }
}

async function publish(destination: string, demo: boolean, operation: Operation, write: Store['backup']) {
  requireNewPath(destination)
  const parent = dirname(destination)
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  const temp = mkdtempDisposableSync(join(parent, '.featfolk-backup-'))
  try {
    const stage = join(temp.path, 'database.sqlite')
    closeSync(openSync(stage, 'wx', 0o600))
    await write(stage)
    prepareCopy(stage, demo, operation)
    requireNewPath(destination)
    // Link the closed, validated file in one step. A concurrent creator always wins over us.
    linkSync(stage, destination)
    if (process.platform !== 'win32') {
      const directory = openSync(parent, 'r')
      try {
        fsyncSync(directory)
      } finally {
        closeSync(directory)
      }
    }
    return destination
  } finally {
    temp.remove()
  }
}

async function fromPath(source: string, destination: string, demo: boolean, operation: Operation) {
  if (!lstatSync(source).isFile()) throw new Error('Choose a regular SQLite database file.')
  if (operation === 'restore' && hasSidecar(source)) {
    throw new Error('Restore requires a standalone backup without SQLite sidecars.')
  }
  // openStore runs migrations. Even a failed upgrade must leave the original schema usable.
  const db = new DatabaseSync(source, { readOnly: true, timeout: 5000 })
  try {
    db.exec('PRAGMA trusted_schema=OFF')
    checkSchema(db, demo, operation)
    return await publish(destination, demo, operation, (file) => backup(db, file))
  } finally {
    db.close()
  }
}

export function backupDatabase(source: string, destination: string, demo: boolean): Promise<string> {
  return fromPath(source, destination, demo, 'backup')
}

export function restoreDatabase(source: string, destination: string, demo: boolean): Promise<string> {
  return fromPath(source, destination, demo, 'restore')
}

export async function backupTo(store: Store, destination: string): Promise<string> {
  const mode = store.one<{ mode: string }>('SELECT mode FROM instance')?.mode
  return publish(destination, mode === 'demo', 'backup', store.backup)
}
