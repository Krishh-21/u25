import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHmac } from 'node:crypto'
import request from 'supertest'
import { settings, start } from '../server/runtime.ts'
import { runOperation } from '../server/db/commands.ts'
import { openStore } from '../server/db/store.ts'
import { requireRuntime } from '../server/launch/config.ts'
import { productionInputs, secret } from './launch-fixture.ts'

let dir: ReturnType<typeof mkdtempDisposableSync>
let root: string
let database: string
let env: NodeJS.ProcessEnv
const input = (fields: NodeJS.ProcessEnv = {}) => ({ ...settings({ ...env, ...fields }, [], root), port: 0 })
const host = { Host: 'site.example.test', 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '192.0.2.1' }
beforeEach(() => {
  dir = mkdtempDisposableSync(join(tmpdir(), 'featfolk-deployment-'))
  root = dir.path
  database = join(root, 'storage', 'app.sqlite')
  env = productionInputs(database)
  mkdirSync(join(root, 'dist'))
  writeFileSync(join(root, 'dist', 'index.html'), '<html>Featfolk</html>')
})
afterEach(() => dir.remove())

it('requires the matching launch settings for all writable commands, including apparently read-only status', async () => {
  const config = input()
  await runOperation(config, ['init'])
  const local = settings({ FEATFOLK_DEMO: '0', FEATFOLK_DB: database }, [], root)
  const other = input({ PUBLIC_ORIGIN: 'https://other.example.test' })
  for (const command of ['cleanup', 'status', 'reports', 'stats']) {
    await expect(runOperation(local, [command])).rejects.toThrow(/protected/)
    await expect(runOperation({ ...config, launch: undefined }, [command])).rejects.toThrow(/protected/)
    await expect(runOperation(other, [command])).rejects.toThrow(/bound/)
  }
  await expect(runOperation(config, ['cleanup'])).resolves.toContain('Unused images')
  await expect(runOperation(local, ['check'])).resolves.toMatchObject({ ok: true })
  const copy = join(root, 'offline.sqlite')
  const fresh = { ...local, database: join(root, 'restored.sqlite') }
  await runOperation(local, ['backup', copy])
  await runOperation(fresh, ['restore', copy])
  await expect(runOperation(fresh, ['cleanup'])).rejects.toThrow(/protected/)
})

it('keeps the site unbound until startup upgrades the local database', async () => {
  openStore(database, false).close()
  const config = input()
  await expect(runOperation(config, ['cleanup'])).rejects.toThrow(/bound/)
  const instance = await start(config)
  await instance.stop()
  await expect(runOperation(config, ['status'])).resolves.toMatchObject({ protected: true })
})

it('checks an existing site binding before migration even on a transitional schema', async () => {
  const config = input()
  await runOperation(config, ['init'])
  const db = new DatabaseSync(database)
  try {
    db.exec('PRAGMA user_version=3')
  } finally {
    db.close()
  }
  const local = settings({ FEATFOLK_DEMO: '0', FEATFOLK_DB: database }, [], root)
  await expect(start({ ...local, port: 0 })).rejects.toThrow(/protected/)
  const untouched = new DatabaseSync(database, { readOnly: true })
  try {
    expect(untouched.prepare('PRAGMA user_version').get()?.user_version).toBe(3)
    expect(existsSync(join(root, 'storage', 'backups'))).toBe(false)
  } finally {
    untouched.close()
  }
})

it.each(['wrong owner', 'group access'])('refuses a production directory with %s', async (issue) => {
  const config = input()
  const parent = join(root, 'storage')
  mkdirSync(parent, { mode: 0o700 })
  const uid = statSync(parent).uid + Number(issue === 'wrong owner')
  if (issue === 'group access') chmodSync(parent, 0o750)
  // Expose the POSIX identity API even on the Windows test runner.
  vi.stubGlobal('process', Object.create(process, { geteuid: { value: () => uid } }))
  try {
    await expect(runOperation(config, ['init'])).rejects.toThrow(/private/i)
    expect(existsSync(database)).toBe(false)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('refuses exposed POSIX storage before init, startup and writable commands without changing permissions', async () => {
  const config = input()
  const parent = join(root, 'storage')
  mkdirSync(parent, { mode: 0o700 })
  if (process.platform !== 'win32') {
    chmodSync(parent, 0o755)
    await expect(runOperation(config, ['init'])).rejects.toThrow(/private/i)
    expect(existsSync(database)).toBe(false)
    expect(statSync(parent).mode & 0o777).toBe(0o755)
    chmodSync(parent, 0o700)
  }
  await runOperation(config, ['init'])
  if (process.platform !== 'win32') {
    expect(statSync(database).mode & 0o777).toBe(0o600)
    for (const [path, mode] of [
      [database, 0o644],
      [parent, 0o750],
    ] as const) {
      chmodSync(path, mode)
      await expect(runOperation(config, ['cleanup'])).rejects.toThrow(/private/i)
      await expect(start(config)).rejects.toThrow(/private/i)
      expect(statSync(path).mode & 0o777).toBe(mode)
      chmodSync(path, path === database ? 0o600 : 0o700)
    }
  }
  await expect(runOperation(config, ['status'])).resolves.toMatchObject({ protected: true })
})

it('requires a signed, bounded, unaltered webhook body and never bypasses browser checks on other paths', async () => {
  const key = secret()
  const config = input({
    FEATFOLK_INITIALIZE: '1',
    FEATFOLK_PAYMENTS: 'test',
    RAZORPAY_KEY_ID: 'rzp_test_' + secret(),
    RAZORPAY_KEY_SECRET: secret(),
    RAZORPAY_WEBHOOK_SECRET: key,
  })
  const service = await start(config)
  try {
    const send = (raw: string, signature: string, id = 'event_1') =>
      request(service.server)
        .post('/api/v1/webhooks/razorpay')
        .set(host)
        .set('Content-Type', 'application/json')
        .set('X-Razorpay-Signature', signature)
        .set('X-Razorpay-Event-Id', id)
        .send(raw)
    const raw = '{ "event": "unrelated",   "payload": {} }'
    const signature = createHmac('sha256', key).update(raw).digest('hex')
    await send(raw, 'wrong').expect(401)
    await send(raw + ' ', signature).expect(401)
    await send(raw, signature, '').expect(400)
    await send(raw, signature).expect(200, { ok: true })
    await send('a'.repeat(131073), signature).expect(413)
    await request(service.server).post('/api/v1/auth/email-code').set(host).send({}).expect(403)
  } finally {
    await service.stop()
  }
})

it('requires deliberate configuration and redacts invalid secret inputs', () => {
  for (const key of Object.keys(env).filter((key) => key !== 'NODE_ENV')) {
    expect(() => input({ [key]: undefined }), key).toThrow()
  }
  for (const patch of [
    { PUBLIC_ORIGIN: 'https://user:secret@example.test' },
    { PUBLIC_ORIGIN: 'https://example.test/path' },
    { PUBLIC_ORIGIN: 'https://localhost' },
    { PUBLIC_ORIGIN: 'https://127.0.0.1' },
    { FEATFOLK_DEMO: 'yes' },
    { FEATFOLK_OPERATOR: 'Line\nBreak' },
    { FEATFOLK_DB: 'relative.sqlite' },
    { FEATFOLK_DB: join(root, 'web', 'file.sqlite') },
    { FEATFOLK_DB: join(root, 'dist', '..sibling', 'file.sqlite') },
    { FEATFOLK_MAIL_KEY: '0'.repeat(64) },
    { FEATFOLK_MAIL_FROM: 'bad' },
    { FEATFOLK_SUPPORT_EMAIL: 'bad' },
    { RESEND_API_KEY: 'invalid' },
    { FEATFOLK_PAYMENTS: 'maybe' },
    { FEATFOLK_INITIALIZE: 'true' },
    { FEATFOLK_PROXY: 'wrong' },
    { FEATFOLK_PROXY: 'render' },
    { NODE_ENV: 'staging' },
  ])
    expect(() => input(patch)).toThrow()
  const privatePart = secret()
  try {
    input({ RESEND_API_KEY: privatePart })
    expect.fail()
  } catch (error) {
    expect(String(error)).not.toContain(privatePart)
  }
  symlinkSync(join(root, 'dist'), join(root, 'public-alias'), 'junction')
  expect(() => input({ FEATFOLK_DB: join(root, 'public-alias', 'app.sqlite') })).toThrow(/served/)
  expect(() => requireRuntime('24.11.1', '3.50.4')).toThrow()
  expect(() => requireRuntime('24.24.0', '3.54.1')).not.toThrow()
  expect(() => requireRuntime('24.15.0', '3.51.2')).toThrow()
  expect(() => requireRuntime('23.0.0', '3.51.3')).toThrow()
  expect(() => requireRuntime('24.15.0', '3.51.3')).not.toThrow()
  expect(existsSync(database)).toBe(false)
})
it('keeps provider secrets server-only, guards test vs live settings and accepts the optional hosting adapter', () => {
  const runtime = input()
  expect(runtime.host).toBe('127.0.0.1')
  expect(runtime.launch?.site).toMatchObject({
    operator: env.FEATFOLK_OPERATOR,
    supportEmail: env.FEATFOLK_SUPPORT_EMAIL,
    payments: 'off',
  })
  expect(runtime.launch?.gateway).toBeUndefined()
  const keys = {
    RAZORPAY_KEY_ID: 'rzp_test_' + secret(),
    RAZORPAY_KEY_SECRET: secret(),
    RAZORPAY_WEBHOOK_SECRET: secret(),
  }
  expect(() => input({ FEATFOLK_PAYMENTS: 'test' })).toThrow()
  expect(() => input({ ...keys, FEATFOLK_PAYMENTS: 'live' })).toThrow()
  expect(() =>
    input({ ...keys, FEATFOLK_PAYMENTS: 'test', RAZORPAY_WEBHOOK_SECRET: keys.RAZORPAY_KEY_SECRET }),
  ).toThrow()
  const configured = input({ ...keys, FEATFOLK_PAYMENTS: 'test' })
  expect(configured.launch?.gateway?.mode).toBe('test')
  expect(JSON.stringify(configured.launch?.site)).not.toMatch(/secret|re_|rzp_|mail_key/i)
  const live = { ...keys, RAZORPAY_KEY_ID: 'rzp_live_' + secret(), FEATFOLK_PAYMENTS: 'live' }
  expect(() => input(live)).toThrow(/ROUTE/)
  expect(input({ ...live, FEATFOLK_ROUTE_ACTIVE: '1' }).launch?.gateway?.mode).toBe('live')
  expect(input({ RENDER: 'true', FEATFOLK_PROXY: 'render' }).host).toBe('0.0.0.0')
  expect(input({ FEATFOLK_PROXY: 'container' }).host).toBe('0.0.0.0')
})
it('refuses a missing production volume until initialized, probes only safe status, enforces host, and drains twice', async () => {
  const config = input()
  await expect(start(config)).rejects.toThrow(/init/)
  expect(existsSync(database)).toBe(false)
  await expect(runOperation(config, ['init'])).resolves.toContain('initialized')
  await expect(runOperation(config, ['init'])).rejects.toThrow()
  const instance = await start(config)
  try {
    const app = request(instance.server)
    await app.get('/healthz').expect(200, { ok: true })
    await app.get('/readyz').expect(200, { ok: true })
    await app.get('/api/v1/state').expect(421)
    await app.get('/api/v1/state').set('Host', host.Host).expect(400)
    const state = await app.get('/api/v1/state').set(host).expect(200)
    expect(state.headers['x-request-id']).toBeTruthy()
    expect(state.body.data.site.payments).toBe('off')
    expect(state.body.data.demoEnabled).toBe(false)
    expect(state.text).not.toMatch(/re_|rzp_|apiKey|mailKey|headers/)
    await app.get('/terms').set(host).expect(200)
  } finally {
    await Promise.all([instance.stop(), instance.stop()])
  }
  const restarted = await start(config)
  await restarted.stop()
  await expect(start(input({ PUBLIC_ORIGIN: 'https://other.example.test' }))).rejects.toThrow(/bound/)
  await expect(start({ ...config, launch: undefined })).rejects.toThrow(/protected/)
})
it('backs up an old schema before upgrade, keeps operator check read-only, and restores only to a new path', async () => {
  const config = input()
  const earlier = openStore(database, false)
  earlier.run('DROP TABLE member_security')
  earlier.run('PRAGMA user_version=3')
  earlier.close()
  const readVersion = (file: string) => {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      return db.prepare('PRAGMA user_version').get()?.user_version
    } finally {
      db.close()
    }
  }
  const copy = join(root, 'vault', 'old.sqlite')
  await runOperation(config, ['backup', copy])
  expect(readVersion(copy)).toBe(3)
  await runOperation(config, ['check'])
  expect(readVersion(database)).toBe(3)
  await expect(runOperation(config, ['backup', join(root, 'dist', 'unsafe.sqlite')])).rejects.toThrow()
  await expect(runOperation(config, ['restore', copy])).rejects.toThrow()
  const other = input({ FEATFOLK_DB: join(root, 'fresh', 'membership.sqlite') })
  await runOperation(other, ['restore', copy])
  expect(readVersion(other.database)).toBe(3)
  const instance = await start(config)
  await instance.stop()
  expect(readVersion(database)).toBe(7)
  const folder = join(root, 'storage', 'backups')
  const copies = readdirSync(folder)
  expect(copies).toHaveLength(1)
  expect(readVersion(join(folder, copies[0]))).toBe(3)
  expect(await runOperation(config, ['status'])).toMatchObject({ schema: 7, mail: { queued: 0, failed: 0 } })
})
it('allows first boot only by explicit opt-in and protects empty or mis-selected files from replacement', async () => {
  const config = input({ FEATFOLK_INITIALIZE: '1' })
  const instance = await start(config)
  await instance.stop()
  expect(existsSync(config.database)).toBe(true)
  const empty = join(root, 'empty.sqlite')
  writeFileSync(empty, '')
  await expect(start({ ...config, database: empty })).rejects.toThrow()
  const local = join(root, 'demo.sqlite')
  openStore(local, true).close()
  await expect(start({ ...config, database: local })).rejects.toThrow(/mode/)
})
