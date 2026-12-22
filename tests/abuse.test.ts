import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { createApp } from '../server/app.ts'
import { openStore } from '../server/db/store.ts'
import { mailHarness, secret } from './launch-fixture.ts'
import { guardMember, acquire } from '../server/launch/quota.ts'

afterEach(() => vi.useRealTimers())

it('bounds costly jobs and releases capacity after both success and failure', async () => {
  const limit = acquire(1)
  const busy = limit(async () => {
    await Promise.resolve()
    return 'saved'
  })
  await expect(limit(async () => true)).rejects.toMatchObject({ status: 503 })
  expect(await busy).toBe('saved')
  await expect(
    limit(async () => {
      throw Error('failed')
    }),
  ).rejects.toThrow('failed')
  expect(await limit(async () => true)).toBe(true)
})

it('persists address limits across IPs and restart without storing addresses in limit records', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'featfolk-limit-'))
  const database = join(dir.path, 'app.sqlite')
  const { launch } = mailHarness()
  const config = { database, launch, origin: 'https://site.example.test' }
  let site = createApp(config)
  const email = 'address@example.test'
  const login = (address: string, ip: number, password = '') =>
    request(site.app)
      .post('/api/v1/auth/login')
      .set({
        Host: 'site.example.test',
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-For': '192.0.2.' + ip,
        'X-Featfolk': '1',
      })
      .send({ role: 'creator', email: address, password })
  try {
    await login(email, 1, secret()).expect(401)
    for (let n = 2; n <= 15; n++) await login(email, n).expect(400)
    site.close()
    site = createApp(config)
    await login('  ' + email.toUpperCase(), 16).expect(429)
    await login('another@example.test', 16).expect(400)
    const db = openStore(database, false)
    try {
      const rows = db.all('SELECT * FROM auth_limits')
      expect(rows.length).toBeGreaterThan(0)
      expect(JSON.stringify(rows)).not.toContain('@')
    } finally {
      db.close()
    }
  } finally {
    site.close()
    dir.remove()
  }
})

it('bounds unsolicited contact per pair and account without limiting replies or unrelated people', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const store = openStore(':memory:', false)
  try {
    for (let i = 0; i < 4; i++) guardMember(store, 'alice', 'proposal', 'bob')
    expect(() => guardMember(store, 'alice', 'proposal', 'bob')).toThrow(/wait/i)
    guardMember(store, 'alice', 'proposal', 'other')
    guardMember(store, 'other', 'proposal', 'bob')
    for (let i = 0; i < 10; i++) guardMember(store, 'alice', 'brief')
    expect(() => guardMember(store, 'alice', 'brief')).toThrow()
    for (let i = 0; i < 20; i++) guardMember(store, 'alice', 'report')
    expect(() => guardMember(store, 'alice', 'report')).toThrow()
    for (let i = 0; i < 60; i++) guardMember(store, 'alice', 'upload')
    expect(() => guardMember(store, 'alice', 'upload')).toThrow()
    vi.advanceTimersByTime(86400001)
    guardMember(store, 'alice', 'proposal', 'bob')
    guardMember(store, 'alice', 'brief')
  } finally {
    store.close()
  }
})
