import { afterEach, beforeEach, expect, it } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createApp } from '../server/app.ts'
import { bindMode, openStore } from '../server/db/store.ts'
import { restoreDatabase } from '../server/db/backup.ts'
import type { Store } from '../server/db/store.ts'
import { seed } from '../server/sample/seed.ts'
import { report } from '../server/market/safety.ts'
import { editProfile } from '../server/people/profiles.ts'
import { putImage } from '../server/people/media.ts'
import {
  reviewReports,
  resolveReport,
  backupTo,
  removeOrphans,
  inspectDatabase,
} from '../server/db/operations.ts'
import { publishBrief } from '../server/market/briefs.ts'

let root: string
let store: Store
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'featfolk-ops-'))
  store = openStore(join(root, 'live.sqlite'))
  bindMode(store, true)
  seed(store)
})
afterEach(() => {
  store.close()
  rmSync(root, { recursive: true, force: true })
})

it('produces a consistent, restorable SQLite copy without overwriting a previous backup', async () => {
  const destination = join(root, 'recovery.sqlite')
  const details = inspectDatabase(store)
  store.run('INSERT INTO sessions VALUES(?,?,?)', 'device-key', 'sample_tara', Date.now() + 60000)
  store.run('INSERT INTO recovery VALUES(?,?,?)', 'sample_tara', 'one-use-key', new Date().toISOString())
  expect(details).toMatchObject({ ok: true, people: 14, briefs: 8, collabs: 3 })
  await backupTo(store, destination)
  expect(existsSync(destination)).toBe(true)
  await expect(backupTo(store, destination)).rejects.toThrow()
  expect(() => openStore(destination)).toThrow(/restore/)
  const restored = join(root, 'restored.sqlite')
  await restoreDatabase(destination, restored, true)
  const restore = openStore(restored)
  try {
    bindMode(restore, true)
    expect(inspectDatabase(restore)).toEqual(details)
    expect(restore.all('SELECT * FROM sessions')).toEqual([])
    expect(restore.all('SELECT * FROM recovery')).toEqual([])
    expect(store.all('SELECT person FROM sessions')).toHaveLength(1)
    expect(store.all('SELECT person FROM recovery')).toHaveLength(1)
    expect(restore.one('SELECT * FROM people WHERE id=?', 'sample_tara')).toEqual(
      store.one('SELECT * FROM people WHERE id=?', 'sample_tara'),
    )
  } finally {
    restore.close()
  }
})

it('upgrades a v1 workspace without replacing existing accounts or conversations', () => {
  const path = join(root, 'upgrade.sqlite')
  const earlier = openStore(path)
  bindMode(earlier, true)
  seed(earlier)
  const previous = inspectDatabase(earlier)
  earlier.run('DROP TABLE IF EXISTS restrictions')
  earlier.run('DROP TABLE IF EXISTS recovery')
  earlier.run('PRAGMA user_version=1')
  earlier.close()
  expect(() => createApp({ database: path, demo: false }).close()).toThrow(/mode/)
  const untouched = new DatabaseSync(path, { readOnly: true })
  try {
    expect(untouched.prepare('PRAGMA user_version').get()).toEqual({ user_version: 1 })
    expect(
      untouched.prepare("SELECT name FROM sqlite_schema WHERE name IN ('recovery','restrictions')").all(),
    ).toEqual([])
  } finally {
    untouched.close()
  }
  const upgraded = openStore(path)
  try {
    bindMode(upgraded, true)
    expect(inspectDatabase(upgraded)).toEqual(previous)
    expect(upgraded.one('PRAGMA user_version')).toEqual({ user_version: 7 })
    expect(upgraded.all('SELECT * FROM mail_outbox')).toEqual([])
    expect(upgraded.all('SELECT * FROM recovery')).toEqual([])
    expect(upgraded.all('SELECT * FROM restrictions')).toEqual([])
    upgraded.run('PRAGMA user_version=99')
  } finally {
    upgraded.close()
  }
  expect(() => openStore(path)).toThrow(/newer/)
})

it('gives the operator private reports and supports a single acknowledged resolution', () => {
  const reason = 'Repeated spam about an unrelated event.'
  report(store, 'sample_kabir', { profileId: 'sample_tara', reason })
  const items = reviewReports(store)
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ target: 'tara', author: 'kabir', reason })
  expect(JSON.stringify(items)).not.toMatch(/email|password|cookie|digest/)
  resolveReport(store, items[0].id)
  expect(reviewReports(store)).toEqual([])
  expect(() => resolveReport(store, items[0].id)).toThrow()
  expect(() => resolveReport(store, 'unrelated')).toThrow()
})

it('reclaims forgotten uploads only after a grace period and retains private profile and brief images', () => {
  const owner = 'sample_tara'
  const media = () => putImage(store, owner, Buffer.from('sample')).url
  const avatar = media()
  const image = media()
  const attachment = media()
  const orphan = media()
  publishBrief(store, owner, {
    title: 'Model call',
    description: 'Search for a streetwear collaborator',
    category: 'Fashion',
    location: 'Goa',
    remote: false,
    languages: ['English'],
    image: attachment,
    deadline: '2036-01-01',
    terms: {
      mode: 'gift',
      due: '2036-02-01',
      work: '',
      perk: 'Print',
      payment: '',
      fee: 0,
      currency: 'INR',
      credit: '',
      rights: '',
      revisions: 0,
      posting: false,
    },
  })
  editProfile(store, owner, {
    avatar,
    published: false,
    portfolio: [{ title: 'Test', role: '', image, url: '' }],
  })
  store.run('UPDATE media SET created_at=?', new Date(Date.now() - 8 * 86400000).toISOString())
  const fresh = media()
  expect(removeOrphans(store)).toBe(1)
  expect(removeOrphans(store)).toBe(0)
  for (const url of [fresh, avatar, image, attachment]) {
    expect(store.one('SELECT 1 FROM media WHERE id=?', url.split('/').at(-1)!)).toBeDefined()
  }
  expect(store.one('SELECT 1 FROM media WHERE id=?', orphan.split('/').at(-1)!)).toBeUndefined()
})
