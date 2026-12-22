import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'

let service: ReturnType<typeof createApp>
const password = randomBytes(18).toString('base64url')
const user = { email: 'me@example.test', password, name: 'Riya Shah', role: 'creator' }
const fields = { headline: 'Design and illustration', city: 'Surat', categories: ['Design'], published: true }
const api = '/api/v1'
const header = { 'X-Featfolk': '1' }
const register = (client: ReturnType<typeof request.agent>, body = user) =>
  client
    .post(api + '/auth/register')
    .set(header)
    .send(body)

beforeEach(() => {
  service = createApp({ database: ':memory:', demo: false, rateLimit: false })
})
afterEach(() => service.close())

describe('Login and account safeguards', () => {
  it('keeps local demo and member logins separate even when a browser sends both cookies', async () => {
    const practice = createApp({ database: ':memory:', demo: true, rateLimit: false })
    try {
      const account = await register(request.agent(service.app)).expect(201)
      const demo = await request(practice.app)
        .post(api + '/auth/demo')
        .set(header)
        .send({ profileId: 'sample_tara' })
        .expect(200)
      const memberCookie = account.get('set-cookie')![0].split(';')[0]
      const sampleCookie = demo.get('set-cookie')![0].split(';')[0]
      expect(memberCookie.split('=')[0]).not.toBe(sampleCookie.split('=')[0])
      const combined = [memberCookie, sampleCookie].join('; ')
      const who = async (server: typeof service) =>
        (
          await request(server.app)
            .get(api + '/state')
            .set('Cookie', combined)
        ).body.data.me
      expect((await who(service)).id).toBe(account.body.data.me.id)
      expect((await who(practice)).id).toBe('sample_tara')
      await request(practice.app)
        .post(api + '/auth/logout')
        .set(header)
        .set('Cookie', combined)
        .expect(200)
      expect(await who(practice)).toBeNull()
      expect((await who(service)).id).toBe(account.body.data.me.id)
    } finally {
      practice.close()
    }
  })

  it('requires the matching role, protects cookies and invalidates a session on logout', async () => {
    const client = request.agent(service.app)
    const created = await register(client)
    expect(created.status).toBe(201)
    expect(created.body.data.me).toMatchObject({ name: user.name, role: 'creator', published: false })
    const cookie = created.get('set-cookie')![0]
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect((await client.get(api + '/state')).body.data.email).toBe(user.email)
    await client
      .post(api + '/auth/logout')
      .set(header)
      .expect(200)
    const stale = await client.get(api + '/state').set('cookie', cookie.split(';')[0])
    expect(stale.body.data.me).toBeNull()
    const login = (role: string, secret = password) =>
      client
        .post(api + '/auth/login')
        .set(header)
        .send({ email: user.email.toUpperCase(), role, password: secret })
    await login('brand').expect(401)
    await login('creator', 'invalid input').expect(401)
    await login('creator').expect(200)
    await register(client, { ...user, email: user.email.toUpperCase() }).expect(409)
    expect((await client.get(api + '/state')).body.data.me.handle).toBe('riya-shah')
  })

  it('rotates credentials and sessions after a password change and never returns the hash', async () => {
    const first = request.agent(service.app)
    const other = request.agent(service.app)
    await register(first)
    const login = (value: string) =>
      other
        .post(api + '/auth/login')
        .set(header)
        .send({ email: user.email, password: value, role: 'creator' })
    await login(password).expect(200)
    const replacement = randomBytes(21).toString('hex')
    const update = (current: string) =>
      first
        .put(api + '/auth/password')
        .set(header)
        .send({ current, password: replacement })
    await update('incorrect password').expect(401)
    const changed = await update(password).expect(200)
    expect(changed.text).not.toContain('scrypt')
    expect(changed.text).not.toContain(replacement)
    expect((await other.get(api + '/state')).body.data.me).toBeNull()
    expect((await first.get(api + '/state')).body.data.me.name).toBe(user.name)
    await login(password).expect(401)
    await login(replacement).expect(200)
  })

  it('rejects cross-origin writes, wrong content, unauthenticated edits and unexpected roles', async () => {
    const client = request.agent(service.app)
    await client
      .post(api + '/auth/register')
      .send(user)
      .expect(403)
    await register(client).set('Origin', 'https://unrelated.example').expect(403)
    await register(client).set('Sec-Fetch-Site', 'cross-site').expect(403)
    await client
      .patch(api + '/me')
      .set(header)
      .send(fields)
      .expect(401)
    await register(client, { ...user, role: 'admin' }).expect(400)
    await register(client, { ...user, password: '123' }).expect(400)
    await client.get(api + '/missing').expect(404)
    const badJson = await client
      .post(api + '/auth/login')
      .set(header)
      .type('json')
      .send('{x')
      .expect(400)
    expect(badJson.body.success).toBe(false)
    expect(badJson.text).not.toMatch(/SyntaxError|stack/)
  })

  it('stores a member and session across clean restarts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'featfolk-private-'))
    const database = join(dir, 'state.sqlite')
    const active = createApp({ database })
    const created = await register(request.agent(active.app))
    const token = created.get('set-cookie')![0].split(';')[0]
    active.close()
    const restarted = createApp({ database })
    try {
      const result = await request(restarted.app)
        .get(api + '/state')
        .set('Cookie', token)
      expect(result.body.data.me.handle).toBe('riya-shah')
    } finally {
      restarted.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('A profile has an explicit visibility boundary', () => {
  it('does not publish incomplete profiles, strips private email and preserves unique handles', async () => {
    const client = request.agent(service.app)
    const stranger = request.agent(service.app)
    const edit = (patch: object) =>
      client
        .patch(api + '/me')
        .set(header)
        .send(patch)
    await register(client)
    await edit({ published: true }).expect(400)
    await edit({ role: 'brand' }).expect(400)
    await edit({ links: ['javascript:void(0)'] }).expect(400)
    await edit({ links: ['https://name:secret@example.org/'] }).expect(400)
    await edit({ portfolio: [{ title: 'Unlinked', image: '', role: '', url: '' }] }).expect(400)
    await edit({ avatar: 'https://example.org/pic.jpg' }).expect(400)
    await edit({ ...fields, languages: ['ગુજરાતી'], links: ['https://example.com/riya'] }).expect(200)
    const publicResult = await stranger.get(api + '/state')
    expect(publicResult.body.data.profiles).toHaveLength(1)
    expect(publicResult.text).not.toContain(user.email)
    const account = await register(stranger, { ...user, email: 'second@example.test' })
    expect(account.body.data.me.handle).not.toBe('riya-shah')
    const target = publicResult.body.data.profiles[0].id
    const save = () => stranger.put(api + '/saved/' + target).set(header)
    await save().expect(200)
    expect((await save()).body.data.saved).toEqual([target])
    expect((await stranger.delete(api + '/saved/' + target).set(header)).body.data.saved).toEqual([])
    await edit({ published: false }).expect(200)
    expect((await request(service.app).get(api + '/state')).body.data.profiles).toEqual([])
  })

  it('permits local personas only when explicitly enabled', async () => {
    await request(service.app)
      .post(api + '/auth/demo')
      .set(header)
      .send({ profileId: 'tara' })
      .expect(404)
    const local = createApp({ database: ':memory:', demo: true, rateLimit: false })
    try {
      const client = request.agent(local.app)
      const browse = await client.get(api + '/state')
      const { profiles, briefs, demoEnabled } = browse.body.data
      expect(demoEnabled).toBe(true)
      expect(briefs.length).toBeGreaterThan(4)
      expect(profiles.length).toBeGreaterThan(9)
      const demo = await client
        .post(api + '/auth/demo')
        .set(header)
        .send({ profileId: profiles[0].id })
        .expect(200)
      expect(demo.body.data.me.demo).toBe(true)
      await client
        .put(api + '/auth/password')
        .set(header)
        .send({ current: password, password })
        .expect(403)
      const normal = await register(client)
      await client
        .post(api + '/auth/demo')
        .set(header)
        .send({ profileId: normal.body.data.me.id })
        .expect(404)
    } finally {
      local.close()
    }
  })
})
