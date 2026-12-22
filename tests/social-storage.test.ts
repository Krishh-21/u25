import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, afterEach, beforeEach, expect, vi } from 'vitest'
import { openStore, type Store } from '../server/db/store.ts'
import { backupTo, restoreDatabase } from '../server/db/backup.ts'
import { runOperation } from '../server/db/commands.ts'
import { restrict, reinstate } from '../server/db/moderation.ts'
import { block, report } from '../server/market/safety.ts'
import { snapshot } from '../server/market/snapshot.ts'
import { exportAccount } from '../server/people/export.ts'
import { blankProfile, createPerson } from '../server/people/profiles.ts'
import { attach, day } from '../server/social/links.ts'
import { grantManager } from '../server/social/grants.ts'
import type { Candidate } from '../server/social/types.ts'
import { settings } from '../server/runtime.ts'
import { productionInputs, secret } from './launch-fixture.ts'

let directory: ReturnType<typeof mkdtempDisposableSync>
let store: Store
let owner: string
let other: string
let env: NodeJS.ProcessEnv
const config = (overrides: NodeJS.ProcessEnv = {}) => settings({ ...env, ...overrides }, [], directory.path)
const channel: Candidate = {
  subject: 'UC' + 'x'.repeat(22),
  provider: 'youtube',
  url: 'https://www.youtube.com/channel/UC' + 'x'.repeat(22),
  label: 'A channel only for storage tests',
}
const instagram: Candidate = {
  subject: '140000000007',
  accountId: '150000000008',
  provider: 'instagram',
  label: '@studio_only_for_storage',
  url: 'https://www.instagram.com/studio_only_for_storage/',
}

beforeEach(async () => {
  directory = mkdtempDisposableSync(join(tmpdir(), 'ff-storage-'))
  const dist = join(directory.path, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(
    join(dist, 'index.html'),
    '<script src="/assets/index.js"></script><link rel="stylesheet" href="/assets/pages.css">',
  )
  for (const path of ['assets/index.js', 'assets/pages.css', 'third-party-licenses.md'])
    writeFileSync(join(dist, path), 'Isolated build')
  env = {
    ...productionInputs(join(directory.path, 'private', 'test.sqlite')),
    YOUTUBE_CLIENT_ID: '341-browser.apps.googleusercontent.com',
    YOUTUBE_CLIENT_SECRET: secret(),
    FEATFOLK_SOCIAL_KEY: randomBytes(32).toString('hex'),
  }
  const input = config()
  await runOperation(input, ['init'])
  store = openStore(input.database, false)
  owner = createPerson(
    store,
    'creator',
    { ...blankProfile('Studio Test'), published: true },
    { email: 'creator@example.test', password: secret() },
  )
  other = createPerson(
    store,
    'brand',
    { ...blankProfile('Brand Test'), published: true },
    { email: 'brand@example.test', password: secret() },
  )
})
afterEach(() => {
  vi.restoreAllMocks()
  store.close()
  directory.remove()
})

function connect() {
  const grant = grantManager(store, config().launch!.social!).reserve(
    { accounts: [channel], credential: secret() },
    Date.now() + 600000,
  )
  attach(store, owner, 'youtube', channel, true, false, Date.now(), grant)
  attach(store, owner, 'instagram', instagram, false, false, Date.now())
}

it('reports only aggregate connection health, catches a missing or wrong key offline, and cleans expired checks', async () => {
  connect()
  const network = vi.spyOn(globalThis, 'fetch')
  const checked = await runOperation(config(), ['preflight'])
  expect(checked).toMatchObject({ social: { instagram: false, dm: false, youtube: true } })
  const status = await runOperation(config(), ['status'])
  expect(status).toMatchObject({ social: { links: 2, revocations: 0 } })
  for (const value of [owner, channel.label, channel.subject, instagram.subject, env.FEATFOLK_SOCIAL_KEY]) {
    expect(JSON.stringify([checked, status])).not.toContain(value)
  }
  await expect(
    runOperation(config({ FEATFOLK_SOCIAL_KEY: randomBytes(32).toString('hex') }), ['preflight']),
  ).rejects.toThrow(/key/i)
  await expect(
    runOperation(
      config({
        FEATFOLK_SOCIAL_KEY: undefined,
        YOUTUBE_CLIENT_SECRET: undefined,
        YOUTUBE_CLIENT_ID: undefined,
      }),
      ['preflight'],
    ),
  ).rejects.toThrow(/YouTube/)
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 28 * day + 10)
  await runOperation(config(), ['cleanup'])
  expect(await runOperation(config(), ['status'])).toMatchObject({ social: { links: 0, revocations: 1 } })
  expect(network).not.toHaveBeenCalled()
})

it('scrubs all grants, confirmations, names and account references from backup bytes and restores the members', async () => {
  connect()
  const marker = secret()
  store.run('INSERT INTO social_deletions VALUES(?,?)', marker, Date.now() + day)
  const grant = store.one<{ sealed: string }>('SELECT sealed FROM social_grants')!
  const tag = store.one<{ channel: string }>('SELECT channel FROM social_claims')!
  const copy = join(directory.path, 'social-backup.sqlite')
  await backupTo(store, copy)
  const bytes = readFileSync(copy)
  for (const value of [
    marker,
    grant.sealed,
    tag.channel,
    channel.label,
    channel.subject,
    instagram.label,
    instagram.subject,
  ]) {
    expect(bytes.includes(Buffer.from(value))).toBe(false)
  }
  const restoredPath = join(directory.path, 'restored.sqlite')
  await restoreDatabase(copy, restoredPath, false)
  const restored = openStore(restoredPath, false)
  try {
    for (const table of ['social_links', 'social_grants', 'social_deletions', 'social_claims']) {
      expect(restored.all('SELECT * FROM ' + table)).toEqual([])
      expect(store.all('SELECT * FROM ' + table).length).toBeGreaterThan(0)
    }
    expect(snapshot(restored, owner, false).me?.id).toBe(owner)
    expect(snapshot(restored, owner, false).connections).toEqual([])
    expect(restored.one('PRAGMA foreign_key_check')).toBeUndefined()
  } finally {
    restored.close()
  }
})

it('keeps a blocked profile projection minimal, withdraws claims on restriction and does not resurrect them', () => {
  connect()
  expect(snapshot(store, undefined, false).profiles.find((p) => p.id === owner)?.socials).toMatchObject([
    { label: channel.label },
  ])
  expect(exportAccount(store, owner, false).connections).toHaveLength(2)
  expect(exportAccount(store, other, false).connections).toEqual([])
  block(store, other, owner, true)
  const limited = snapshot(store, other, false).profiles.find((p) => p.id === owner)
  expect(limited?.socials).toBeUndefined()
  const reference = report(store, other, { profileId: owner, reason: 'This account was linked incorrectly.' })
  restrict(store, reference)
  expect(store.all('SELECT id FROM social_links')).toEqual([])
  expect(store.one('SELECT due FROM social_grants')).toEqual({ due: 0 })
  reinstate(store, reference)
  expect(snapshot(store, owner, false).connections).toEqual([])
})

it('enforces both professional identifiers, scoped senders and case-insensitive Instagram handles independently', () => {
  attach(store, owner, 'instagram', instagram, false, false, Date.now())
  for (const candidate of [
    { ...instagram, subject: '890', label: '@renamed' },
    { ...instagram, accountId: '903', label: '@another' },
    { ...instagram, subject: '5200', accountId: undefined, label: instagram.label.toUpperCase() },
  ]) {
    expect(() =>
      attach(store, other, candidate.accountId ? 'instagram' : 'dm', candidate, false, false, Date.now()),
    ).toThrow(/connection/)
  }
  expect(store.all('SELECT id FROM social_links')).toHaveLength(1)
})
