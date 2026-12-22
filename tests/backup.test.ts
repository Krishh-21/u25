import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { backupDatabase, restoreDatabase } from '../server/db/backup.ts'
import { backupTo } from '../server/db/operations.ts'
import { moderationSchema, recoverySchema, schema } from '../server/db/schema.ts'
import { openStore, safeWal } from '../server/db/store.ts'

let directory: ReturnType<typeof mkdtempDisposableSync>
let live: string
let snapshot: string
let restored: string

beforeEach(() => {
  directory = mkdtempDisposableSync(join(tmpdir(), 'featfolk-backup-'))
  live = join(directory.path, 'member.sqlite')
  snapshot = join(directory.path, 'snapshot.sqlite')
  restored = join(directory.path, 'restored.sqlite')
})

afterEach(() => directory.remove())

function readCopy(file: string, inspect: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    inspect(db)
  } finally {
    db.close()
  }
}

// Use the original migrations directly. openStore() would upgrade the source before the test.
function legacy(version = 3, extra = '') {
  const db = new DatabaseSync(live)
  const transient = randomUUID()
  const password = randomUUID()
  try {
    db.exec(schema)
    db.exec("CREATE TABLE instance(mode TEXT UNIQUE NOT NULL) STRICT; INSERT INTO instance VALUES('member')")
    db.prepare("INSERT INTO people VALUES('p',?,?, 'work', 'creator', 0, '{}', '2026-01-01')").run(
      randomUUID() + '@example.invalid',
      password,
    )
    db.prepare("INSERT INTO sessions VALUES(?, 'p', 1)").run(transient)
    if (version >= 2) {
      db.exec(recoverySchema)
      db.prepare("INSERT INTO recovery VALUES('p',?, '2026-01-01')").run(transient)
    }
    if (version >= 3) db.exec(moderationSchema)
    if (extra) db.exec(extra)
    return { transient, password }
  } finally {
    db.close()
  }
}

it.each([1, 2, 3])(
  'keeps a v%i original and its restore point readable by the prior build',
  async (version) => {
    const { transient, password } = legacy(version)
    const original = readFileSync(live)
    expect(await backupDatabase(live, snapshot, false)).toBe(snapshot)
    expect(readFileSync(live).equals(original)).toBe(true)
    expect(original.includes(transient)).toBe(true)
    const preserved = readFileSync(snapshot)
    expect(preserved.includes(transient)).toBe(false)
    expect(await restoreDatabase(snapshot, restored, false)).toBe(restored)
    expect(readFileSync(snapshot).equals(preserved)).toBe(true)
    for (const path of [snapshot, restored]) {
      if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600)
      readCopy(path, (db) => {
        expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: version })
        expect(db.prepare('SELECT handle, password FROM people').get()).toEqual({ handle: 'work', password })
        expect(db.prepare('SELECT 1 FROM sessions').get()).toBeUndefined()
        if (version >= 2) expect(db.prepare('SELECT 1 FROM recovery').get()).toBeUndefined()
        const tables = db.prepare('SELECT name FROM sqlite_schema WHERE type = ?').all('table')
        expect(tables.some((table) => table.name === 'recovery')).toBe(version >= 2)
        expect(tables.some((table) => table.name === 'restrictions')).toBe(version >= 3)
      })
    }
    expect(readdirSync(directory.path).sort()).toEqual([
      'member.sqlite',
      'restored.sqlite',
      'snapshot.sqlite',
    ])
  },
)

it('takes a consistent snapshot with a live writer and supports a real application restart', async () => {
  const store = openStore(live, true)
  try {
    store.run(
      "INSERT INTO people(id, handle, role, demo, fields, created_at) VALUES('p','work','brand',1,'{}','2026-01-01')",
    )
    store.run("INSERT INTO sessions VALUES(?, 'p', 1)", randomUUID())
    expect(existsSync(live + '-wal')).toBe(safeWal())
    await backupDatabase(live, snapshot, true)
    store.run("UPDATE people SET handle='changed' WHERE id='p'")
    await restoreDatabase(snapshot, restored, true)
    const copy = openStore(restored, true)
    try {
      expect(copy.one('SELECT handle FROM people')).toEqual({ handle: 'work' })
      expect(copy.one('SELECT 1 FROM sessions')).toBeUndefined()
      expect(store.one('SELECT handle FROM people')).toEqual({ handle: 'changed' })
      expect(store.one('SELECT 1 FROM sessions')).toBeDefined()
    } finally {
      copy.close()
    }
  } finally {
    store.close()
  }
})

it('retains consent, profile decisions, payment reservations and history while dropping every access grant', async () => {
  const { transient } = legacy()
  const store = openStore(live, false)
  const when = new Date().toISOString()
  const email = randomUUID() + '@example.invalid'
  const retained = [
    'people',
    'secure_instance',
    'member_security',
    'consents',
    'profile_checks',
    'collabs',
    'payout_accounts',
    'payments',
    'payment_events',
    'payment_disputes',
    'payment_resolutions',
  ]
  const cleared = [
    'sessions',
    'recovery',
    'migration_proofs',
    'email_challenges',
    'mail_outbox',
    'auth_limits',
  ]
  try {
    store.transaction(() => {
      store.run("INSERT INTO secure_instance VALUES(1,'https://site.example.invalid',?)", when)
      store.run("INSERT INTO member_security VALUES('p',?)", when)
      store.run("INSERT INTO consents VALUES('p','1',?)", when)
      store.run(
        "INSERT INTO profile_checks VALUES('check','p','approved','Work','https://work.example.invalid',NULL,?,NULL,?)",
        when,
        when,
      )
      store.run("INSERT INTO people VALUES('b',?,?,'briefs','brand',0,'{}',?)", email, randomUUID(), when)
      store.run("INSERT INTO collabs VALUES('job','b','p',NULL,'Work',1,?,'completed','{}')", when)
      store.run(
        "INSERT INTO payout_accounts(person,mode,account,product,linked_at) VALUES('p','test','maker','product',?)",
        when,
      )
      store.run(
        `INSERT INTO payments(reference,collab,payer,maker,version,mode,account,amount,status,created_at,updated_at)
        VALUES('ref','job','b','p',1,'test','maker',10000,'creating',?,?)`,
        when,
        when,
      )
      store.run(
        "INSERT INTO payment_events VALUES('test',?,?,'ref','reserved',?)",
        randomUUID(),
        randomUUID(),
        when,
      )
      store.run("INSERT INTO collabs VALUES('older','b','p',NULL,'Older',1,?,'completed','{}')", when)
      store.run(
        `INSERT INTO payments(reference,collab,payer,maker,version,mode,account,amount,status,created_at,updated_at)
        VALUES('prior','older','b','p',1,'test','maker',10000,'disputed',?,?)`,
        when,
        when,
      )
      store.run("INSERT INTO payment_disputes(reference,dispute_id) VALUES('prior',?)", randomUUID())
      store.run("INSERT INTO payment_resolutions VALUES('prior',1,'loss',?)", when)
      store.run("INSERT INTO email_challenges VALUES(?,'reset',?,'brand','b',1,100)", transient, email)
      store.run("INSERT INTO mail_outbox VALUES(?,?,'reset',?,0,1,0,100)", randomUUID(), email, transient)
      store.run("INSERT INTO mail_outbox VALUES(?,?,'password',NULL,0,1,0,100)", randomUUID(), email)
      store.run('INSERT INTO auth_limits VALUES(?,1,1,100)', transient)
      store.run("INSERT INTO migration_proofs VALUES('p',?,?)", transient, Date.now() + 1_000)
    })
    await backupDatabase(live, snapshot, false)
    expect(readFileSync(snapshot).includes(transient)).toBe(false)
    await restoreDatabase(snapshot, restored, false)
    const copy = openStore(restored, false)
    try {
      for (const table of retained) {
        const query = `SELECT * FROM ${table} ORDER BY rowid`
        expect(copy.all(query)).toEqual(store.all(query))
      }
      for (const table of cleared) {
        expect(store.one(`SELECT 1 FROM ${table}`)).toBeDefined()
        expect(copy.one(`SELECT 1 FROM ${table}`)).toBeUndefined()
      }
    } finally {
      copy.close()
    }
  } finally {
    store.close()
  }
})

it('rejects an incomplete current schema and unexpected schema triggers before publication', async () => {
  const store = openStore(live, false)
  try {
    store.run('CREATE TRIGGER unexpected AFTER DELETE ON sessions BEGIN DELETE FROM saved; END')
    await expect(backupDatabase(live, snapshot, false)).rejects.toThrow(/schema/i)
    store.run('DROP TRIGGER unexpected')
    store.run('DROP TABLE closed_members')
    await expect(backupDatabase(live, snapshot, false)).rejects.toThrow(/schema/i)
    expect(existsSync(snapshot)).toBe(false)
  } finally {
    store.close()
  }
})

it.each([
  [
    'index columns',
    "DROP INDEX one_review; CREATE UNIQUE INDEX one_review ON events(collab,version) WHERE action='review'",
  ],
  [
    'index predicate',
    "DROP INDEX one_review; CREATE UNIQUE INDEX one_review ON events(collab,actor) WHERE action='message'",
  ],
  [
    'index expression',
    "DROP INDEX single_pending_pitch; CREATE UNIQUE INDEX single_pending_pitch ON collabs(sender,recipient,upper(title)) WHERE brief IS NULL AND stage='pending'",
  ],
  [
    'automatic unique key',
    "DROP TABLE instance; CREATE TABLE instance(mode TEXT NOT NULL) STRICT; INSERT INTO instance VALUES('member')",
  ],
  [
    'automatic key collation',
    'DROP TABLE saved; CREATE TABLE saved(person TEXT NOT NULL REFERENCES people(id), target TEXT NOT NULL, PRIMARY KEY(person,target COLLATE NOCASE)) STRICT',
  ],
  [
    'foreign key action',
    'DROP TABLE saved; CREATE TABLE saved(person TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE, target TEXT NOT NULL, PRIMARY KEY(person,target)) STRICT',
  ],
  [
    'missing foreign key',
    'DROP TABLE saved; CREATE TABLE saved(person TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY(person,target)) STRICT',
  ],
  [
    'extra cascading foreign key',
    'DROP TABLE saved; CREATE TABLE saved(person TEXT NOT NULL, target TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE, PRIMARY KEY(person,target), FOREIGN KEY(person) REFERENCES people(id)) STRICT',
  ],
  ['unexpected unique index', 'CREATE UNIQUE INDEX extra_review ON events(actor)'],
])('rejects drift in the %s even when the tables are empty', async (_kind, damage) => {
  legacy(3, damage)
  await expect(backupDatabase(live, snapshot, false)).rejects.toThrow(/schema/i)
  expect(existsSync(snapshot)).toBe(false)
})

it('requires a standalone backup as the restore source', async () => {
  legacy()
  await backupDatabase(live, snapshot, false)
  await expect(backupDatabase(snapshot, restored, false)).rejects.toThrow(/original/i)
  writeFileSync(snapshot + '-wal', randomUUID())
  await expect(restoreDatabase(snapshot, restored, false)).rejects.toThrow(/sidecar|standalone/i)
  expect(existsSync(restored)).toBe(false)
})

it('refuses to restore a database that still grants access, and refuses cross-mode restores', async () => {
  legacy()
  await expect(restoreDatabase(live, restored, false)).rejects.toThrow(/scrub|credential|session/i)
  await backupDatabase(live, snapshot, false)
  await expect(restoreDatabase(snapshot, restored, true)).rejects.toThrow(/mode/i)
  expect(existsSync(restored)).toBe(false)
})

it('requires an intentional backup, validates it again, and removes the backup marker on restore', async () => {
  legacy(3, 'DELETE FROM sessions; DELETE FROM recovery')
  await expect(restoreDatabase(live, restored, false)).rejects.toThrow(/backup|scrub/i)
  await backupDatabase(live, snapshot, false)
  await restoreDatabase(snapshot, restored, false)
  readCopy(restored, (db) => expect(db.prepare('PRAGMA application_id').get()).toEqual({ application_id: 0 }))
  const dirty = new DatabaseSync(snapshot)
  try {
    dirty.prepare("INSERT INTO recovery VALUES('p',?, '2026-01-01')").run(randomUUID())
  } finally {
    dirty.close()
  }
  const next = join(directory.path, 'next.sqlite')
  await expect(restoreDatabase(snapshot, next, false)).rejects.toThrow(/scrub|credential|recovery/i)
  expect(existsSync(next)).toBe(false)
})

it.each([
  ['PRAGMA user_version = 99', /version|newer/i],
  ['PRAGMA user_version = 0', /version|schema/i],
  ['DROP TABLE collabs', /schema|missing/i],
  ['ALTER TABLE briefs DROP COLUMN closed', /schema|missing/i],
  ['DROP INDEX single_pending_pitch', /schema|missing/i],
  ["INSERT INTO instance VALUES('demo')", /mode/i],
  ["UPDATE instance SET mode='demo'", /mode/i],
  ["PRAGMA foreign_keys=OFF; INSERT INTO sessions VALUES('x','missing',1)", /integrity/i],
] as const)('rejects invalid inputs before publication (%s)', async (damage, error) => {
  legacy(3, damage)
  const original = readFileSync(live)
  await expect(backupDatabase(live, snapshot, false)).rejects.toThrow(error)
  expect(readFileSync(live).equals(original)).toBe(true)
  expect(readdirSync(directory.path)).toEqual(['member.sqlite'])
})

it('rejects an absent, malformed, or unrelated database without creating any output', async () => {
  await expect(backupDatabase(live, snapshot, false)).rejects.toThrow()
  expect(readdirSync(directory.path)).toEqual([])
  writeFileSync(live, randomUUID())
  await expect(backupDatabase(live, snapshot, false)).rejects.toThrow()
  await expect(restoreDatabase(live, snapshot, false)).rejects.toThrow()
  expect(readdirSync(directory.path)).toEqual(['member.sqlite'])
})

it('creates private parent directories only after checking the source and the requested mode', async () => {
  legacy()
  const parent = join(directory.path, 'backup-archive')
  const file = join(parent, 'first.sqlite')
  const target = join(directory.path, 'instance', 'data', 'restored.sqlite')
  await expect(backupDatabase(live, file, true)).rejects.toThrow(/mode/i)
  expect(existsSync(parent)).toBe(false)
  await backupDatabase(live, file, false)
  await restoreDatabase(file, target, false)
  if (process.platform !== 'win32') {
    expect(statSync(parent).mode & 0o777).toBe(0o700)
    expect(statSync(dirname(target)).mode & 0o777).toBe(0o700)
  }
  expect(existsSync(target)).toBe(true)
})

it('scrubs transitional authentication tables even when they predate the schema upgrade', async () => {
  const transient = randomUUID()
  legacy(
    3,
    `
    CREATE TABLE email_challenges(grant_digest TEXT);
    CREATE TABLE mail_outbox(lease TEXT, message TEXT);
    CREATE TABLE AUTH_LIMITS(bucket TEXT);
  `,
  )
  const db = new DatabaseSync(live)
  try {
    db.prepare('INSERT INTO email_challenges VALUES(?)').run(transient)
    db.prepare('INSERT INTO mail_outbox VALUES(?,?)').run(transient, transient)
    db.prepare('INSERT INTO AUTH_LIMITS VALUES(?)').run(transient)
  } finally {
    db.close()
  }
  const original = readFileSync(live)
  expect(original.includes(transient)).toBe(true)
  await backupDatabase(live, snapshot, false)
  expect(readFileSync(live).equals(original)).toBe(true)
  expect(readFileSync(snapshot).includes(transient)).toBe(false)
  await restoreDatabase(snapshot, restored, false)
  readCopy(restored, (db) => {
    for (const name of ['email_challenges', 'mail_outbox', 'auth_limits']) {
      expect(db.prepare(`SELECT 1 FROM ${name}`).get()).toBeUndefined()
    }
  })
})

it('refuses to publish a backup under a reserved SQLite sidecar name', async () => {
  legacy()
  await expect(backupDatabase(live, live + '-wal', false)).rejects.toThrow(/sidecar/i)
  expect(existsSync(live + '-wal')).toBe(false)
})

it.each(['', '-journal', '-wal', '-shm'])(
  'will not replace an existing destination or sidecar (%s)',
  async (suffix) => {
    legacy()
    await backupDatabase(live, snapshot, false)
    const previous = randomUUID()
    writeFileSync(restored + suffix, previous)
    await expect(backupDatabase(live, restored, false)).rejects.toThrow()
    await expect(restoreDatabase(snapshot, restored, false)).rejects.toThrow()
    expect(readFileSync(restored + suffix, 'utf8')).toBe(previous)
    if (suffix) expect(existsSync(restored)).toBe(false)
  },
)

it('allows only one concurrent writer to publish to a path', async () => {
  legacy()
  const attempts = await Promise.allSettled([
    backupDatabase(live, snapshot, false),
    backupDatabase(live, snapshot, false),
  ])
  expect(attempts.map((attempt) => attempt.status).sort()).toEqual(['fulfilled', 'rejected'])
  expect(readdirSync(directory.path).sort()).toEqual(['member.sqlite', 'snapshot.sqlite'])
  await expect(restoreDatabase(snapshot, restored, false)).resolves.toBe(restored)
})

it('never publishes the raw snapshot, even if the underlying backup operation fails midway', async () => {
  const store = openStore(live, false)
  try {
    const failingStore = {
      ...store,
      backup: async (file: string) => {
        await store.backup(file)
        expect(existsSync(snapshot)).toBe(false)
        expect(dirname(file)).not.toBe(directory.path)
        if (process.platform !== 'win32') {
          expect(statSync(dirname(file)).mode & 0o777).toBe(0o700)
          expect(statSync(file).mode & 0o777).toBe(0o600)
        }
        throw new Error('Interrupted')
      },
    }
    await expect(backupTo(failingStore, snapshot)).rejects.toThrow('Interrupted')
  } finally {
    store.close()
  }
  expect(readdirSync(directory.path)).toEqual(['member.sqlite'])
})
