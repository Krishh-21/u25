import { it, expect, afterEach, beforeEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempDisposableSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runOperation } from '../server/db/commands.ts'
import { settings } from '../server/runtime.ts'
import { openStore } from '../server/db/store.ts'
import { productionInputs, secret } from './launch-fixture.ts'
import { blankProfile, createPerson } from '../server/people/profiles.ts'
let tmp: ReturnType<typeof mkdtempDisposableSync>
beforeEach(() => {
  tmp = mkdtempDisposableSync(join(tmpdir(), 'featfolk-preflight-'))
})
afterEach(() => tmp.remove())
function files() {
  const dist = join(tmp.path, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(
    join(dist, 'index.html'),
    '<script src="/assets/ui.js"></script><link rel="stylesheet" href="/assets/ui.css">',
  )
  for (const file of ['assets/ui.js', 'assets/ui.css', 'third-party-licenses.md'])
    writeFileSync(join(dist, file), 'Release')
  return dist
}
it('checks packaged assets and private settings offline without creating the database or exposing inputs', async () => {
  const config = productionInputs(join(tmp.path, 'private', 'people.sqlite'))
  const run = (patch: NodeJS.ProcessEnv = {}) =>
    runOperation(settings({ ...config, ...patch }, [], tmp.path), ['preflight'])
  await expect(run()).rejects.toThrow(/build/)
  const dist = files()
  const result = await run()
  expect(result).toMatchObject({ ok: true, storage: 'uninitialized', payments: 'off', assets: 2 })
  expect(JSON.stringify(result)).not.toContain(config.RESEND_API_KEY)
  expect(JSON.stringify(result)).not.toContain(config.FEATFOLK_MAIL_KEY)
  expect(existsSync(join(tmp.path, 'private'))).toBe(false)
  await expect(runOperation(settings({}, [], tmp.path), ['preflight'])).rejects.toThrow(/production/)
  writeFileSync(join(dist, 'assets', 'ui.css'), '')
  await expect(run()).rejects.toThrow(/build/)
  files()
  const active = settings(config, [], tmp.path)
  await runOperation(active, ['init'])
  expect(await run()).toMatchObject({ ok: true, storage: 'bound', payments: 'off' })
  await expect(run({ PUBLIC_ORIGIN: 'https://other.example.test' })).rejects.toThrow(/bound/)
  await expect(run({ FEATFOLK_INITIALIZE: '1' })).rejects.toThrow(/FEATFOLK_INITIALIZE/)
})
it('distinguishes an upgrade from a blank disk and refuses to initialize over orphaned journals', async () => {
  files()
  const db = join(tmp.path, 'members.sqlite')
  const config = settings(productionInputs(db), [], tmp.path)
  const check = () => runOperation(config, ['preflight'])
  openStore(db, false).close()
  expect(await check()).toMatchObject({ ok: true, storage: 'upgrade-required' })
  expect(readdirSync(tmp.path)).not.toContain('backups')
  const other = join(tmp.path, 'missing.sqlite')
  writeFileSync(other + '-wal', 'pending', { mode: 0o600 })
  await expect(runOperation({ ...config, database: other }, ['preflight'])).rejects.toThrow(/missing/)
  expect(existsSync(other)).toBe(false)
})
it('rejects connecting live checkout to a disk that contains test payout destinations', async () => {
  files()
  const db = join(tmp.path, 'members.sqlite')
  const inputs = {
    ...productionInputs(db),
    RAZORPAY_KEY_SECRET: secret(),
    RAZORPAY_WEBHOOK_SECRET: secret(),
    FEATFOLK_ROUTE_ACTIVE: '1',
  }
  const config = (mode: 'test' | 'live') =>
    settings(
      { ...inputs, FEATFOLK_PAYMENTS: mode, RAZORPAY_KEY_ID: 'rzp_' + mode + '_' + secret() },
      [],
      tmp.path,
    )
  await runOperation(config('test'), ['init'])
  const store = openStore(db, false)
  try {
    const id = createPerson(store, 'creator', blankProfile('Test profile'), {
      email: 'tester@example.test',
      password: 'disabled',
    })
    store.run(
      "INSERT INTO payout_accounts VALUES(?,'test','acc_test','acc_prd_test',?)",
      id,
      new Date().toISOString(),
    )
  } finally {
    store.close()
  }
  await expect(runOperation(config('live'), ['preflight'])).rejects.toThrow(/separate/)
  await expect(runOperation(config('test'), ['preflight'])).resolves.toMatchObject({
    payments: 'test',
    storage: 'bound',
  })
})
