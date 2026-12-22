import { afterEach, expect, it } from 'vitest'
import request from 'supertest'
import { mkdtempSync, rmSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { settings, start } from '../server/runtime.ts'
import type { Runtime } from '../server/runtime.ts'
import { productionInputs } from './launch-fixture.ts'

const directories: string[] = []
function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'featfolk-cmd-'))
  directories.push(root)
  return root
}
afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true })
})

it('defaults to a loopback-only local runtime with separate demo and live files', () => {
  const root = workspace()
  const local = settings({}, [], root)
  expect(local).toMatchObject({ host: '127.0.0.1', port: 4173, demo: true, dev: false })
  const live = settings(
    { ...productionInputs(join(root, 'db', 'app.sqlite')), PUBLIC_ORIGIN: 'https://pilot.example' },
    [],
    root,
  )
  expect(live).toMatchObject({ demo: false, dev: false, origin: 'https://pilot.example' })
  expect(local.database).not.toBe(live.database)
  expect(settings({ FEATFOLK_DEMO: '0' }, ['--dev'], root).demo).toBe(false)
  expect(settings({ PORT: '5555' }, ['--dev'], root)).toMatchObject({ dev: true, port: 5555 })
})

it('rejects unsafe or inconsistent launch settings', () => {
  const root = workspace()
  expect(() => settings({ PORT: 'bad' }, [], root)).toThrow()
  expect(() => settings({ NODE_ENV: 'production' }, [], root)).toThrow()
  expect(() => settings({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'http://live.example' }, [], root)).toThrow()
  expect(() =>
    settings({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://live.example', FEATFOLK_DEMO: '1' }, [], root),
  ).toThrow()
  expect(() =>
    settings({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://live.example' }, ['--dev'], root),
  ).toThrow()
  expect(() => settings({ FEATFOLK_DB: join(root, 'dist', 'live.sqlite') }, [], root)).toThrow()
})

it('serves the web shell on deep links, rejects missing assets and keeps its database private', async () => {
  const root = workspace()
  mkdirSync(join(root, 'dist'))
  writeFileSync(join(root, 'dist', 'index.html'), '<html>View Featfolk</html>')
  const config: Runtime = { ...settings({ FEATFOLK_DEMO: '0' }, [], root), port: 0 }
  const service = await start(config)
  try {
    const app = request(service.server)
    expect(existsSync(config.database)).toBe(true)
    await app
      .get('/creators/my-name')
      .set('Accept', 'text/html')
      .expect(200, /View Featfolk/)
    await app.get('/assets/missing.js').expect(404)
    await app.get('/data/live.sqlite').expect(404)
    await app.get('/.env').expect(404)
    await app.get('/.config/settings').expect(404)
    const result = await app.get('/api/v1/state').expect(200)
    expect(result.body.data.profiles).toEqual([])
    expect(result.headers['cache-control']).toContain('no-store')
    expect(result.headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(result.headers['x-powered-by']).toBeUndefined()
    await app.get('/api/no-such-endpoint').expect(404)
  } finally {
    await service.stop()
  }
})

it('fails with a clear build instruction if assets are missing', async () => {
  const root = workspace()
  await expect(start({ ...settings({}, [], root), port: 0 })).rejects.toThrow('npm run build')
})
