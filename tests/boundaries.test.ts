import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../server/app.ts'

const headers = { 'X-Featfolk': '1' }
it('rejects writes from a stale tab after another tab switches the shared session', async () => {
  const { app, close } = createApp({ database: ':memory:', demo: true, rateLimit: false })
  try {
    const client = request.agent(app)
    await client
      .post('/api/v1/auth/demo')
      .set(headers)
      .set('X-Featfolk-Actor', 'guest')
      .send({ profileId: 'sample_tara' })
      .expect(200)
    await client
      .post('/api/v1/auth/demo')
      .set(headers)
      .set('X-Featfolk-Actor', 'sample_tara')
      .send({ profileId: 'sample_dev' })
      .expect(200)
    const stale = { ...headers, 'X-Featfolk-Actor': 'sample_tara' }
    await client.patch('/api/v1/me').set(stale).send({ name: 'Draft by Tara' }).expect(409)
    await client.post('/api/v1/auth/logout').set(stale).expect(409)
    await client.post('/api/v1/media').set(stale).type('image/png').send(Buffer.from('photo')).expect(409)
    const refresh = await client.get('/api/v1/state').set(stale).expect(200)
    expect(refresh.body.data.me.name).toBe('Dev Nair')
    await client
      .patch('/api/v1/me')
      .set(headers)
      .set('X-Featfolk-Actor', 'sample_dev')
      .send({ name: 'Dev' })
      .expect(200)
  } finally {
    close()
  }
})

it('limits recovery attempts separately from signing in, signing out and a second address', async () => {
  const { app, close } = createApp({ database: ':memory:', origin: 'https://pilot.example' })
  try {
    const submit = (ip: string, route = 'recover') =>
      request(app)
        .post('/api/v1/auth/' + route)
        .set(headers)
        .set('X-Forwarded-For', ip)
        .send({})
    for (let i = 0; i < 8; i++) await submit('192.0.2.91').expect(400)
    await submit('192.0.2.91').expect(429)
    await submit('192.0.2.91', 'login').expect(400)
    await submit('192.0.2.91', 'logout').expect(200)
    await submit('192.0.2.92').expect(400)
  } finally {
    close()
  }
})
describe('Separation between a local demonstration and member data', () => {
  it.each([false, true])('a database opened with demo set to %s cannot switch modes', (demo) => {
    const dir = mkdtempSync(join(tmpdir(), 'featfolk-separation-'))
    const database = join(dir, 'db.sqlite')
    try {
      const first = createApp({ database, demo })
      first.close()
      expect(() => createApp({ database, demo: !demo }).close()).toThrow(/mode/)
      const same = createApp({ database, demo })
      same.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects demo personas on configured public origins', () => {
    expect(() =>
      createApp({ database: ':memory:', demo: true, origin: 'https://public.example' }).close(),
    ).toThrow(/demo/i)
  })

  it('does not project edits to a private account into earlier collaboration partners’ directories', async () => {
    const { app, close } = createApp({ database: ':memory:', demo: true, rateLimit: false })
    try {
      const first = request.agent(app)
      const second = request.agent(app)
      const login = (client: typeof first, profileId: string) =>
        client.post('/api/v1/auth/demo').set(headers).send({ profileId })
      await login(first, 'sample_tara').expect(200)
      await login(second, 'sample_kabir').expect(200)
      await first
        .patch('/api/v1/me')
        .set(headers)
        .send({ published: false, name: 'Draft hidden title', bio: 'Private bio' })
        .expect(200)
      const result = await second.get('/api/v1/state')
      expect(result.text).not.toContain('Draft hidden title')
      expect(result.text).not.toContain('Private bio')
      expect(result.body.data.collabs.length).toBeGreaterThan(0)
      const relogin = await request(app)
        .post('/api/v1/auth/demo')
        .set(headers)
        .send({ profileId: 'sample_tara' })
      expect(relogin.status).toBe(200)
      expect(relogin.body.data.me.name).toBe('Draft hidden title')
    } finally {
      close()
    }
  })

  it('rate limits authentication per client behind one loopback proxy while retaining logout', async () => {
    const origin = 'https://pilot.example'
    const { app, close } = createApp({ database: ':memory:', origin })
    try {
      const submit = (address: string, route = 'login') =>
        request(app)
          .post('/api/v1/auth/' + route)
          .set(headers)
          .set('Origin', origin)
          .set('X-Forwarded-For', address)
          .send({})
      for (let n = 0; n < 30; n++) await submit('192.0.2.10').expect(400)
      await submit('192.0.2.10').expect(429)
      await submit('192.0.2.10', 'logout').expect(200)
      await submit('192.0.2.11').expect(400)
    } finally {
      close()
    }
  })
})
