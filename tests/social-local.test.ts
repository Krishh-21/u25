import request from 'supertest'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.ts'
import { settings } from '../server/runtime.ts'
import { localKeys } from '../server/social/local.ts'
import { secret } from './launch-fixture.ts'

const youtube = {
  YOUTUBE_CLIENT_ID: '1234-abc.apps.googleusercontent.com',
  YOUTUBE_CLIENT_SECRET: secret(),
  FEATFOLK_SOCIAL_KEY: randomBytes(32).toString('hex'),
}
const local = { ...youtube, FEATFOLK_DEMO: '0', PORT: '4176' }
const channel = 'UC' + 'A'.repeat(22)
const network = vi.fn<typeof fetch>()
let folder: string
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'featfolk-local-'))
  network.mockReset()
  vi.stubGlobal('fetch', network)
})
afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(folder, { recursive: true, force: true })
})

it('accepts only YouTube outside production, on loopback, with or without the sample accounts', () => {
  const config = settings(local, [])
  expect(config).toMatchObject({ host: '127.0.0.1', demo: false, launch: undefined, origin: undefined })
  expect(config.social?.youtube).toBeDefined()
  const together = settings({ ...local, FEATFOLK_DEMO: '1' }, [])
  expect(together).toMatchObject({ host: '127.0.0.1', demo: true, launch: undefined, origin: undefined })
  expect(together.social?.youtube).toBeDefined()
  expect(() => settings({ ...local, INSTAGRAM_CLIENT_ID: '123' }, [])).toThrow(/production/)
  expect(() => settings({ ...local, YOUTUBE_CLIENT_SECRET: undefined }, [])).toThrow('YOUTUBE_CLIENT_SECRET')
  expect(network).not.toHaveBeenCalled()
})

it('links a real channel through the local Google return and never marks it as practice', async () => {
  const config = settings(local, [])
  const service = createApp({ ...config, database: ':memory:', rateLimit: false })
  try {
    const agent = request.agent(service.app)
    const post = (path: string, body: object) =>
      agent
        .post('/api/v1' + path)
        .set('X-Featfolk', '1')
        .send(body)
    await post('/auth/register', {
      name: 'Local Maker',
      email: 'maker@example.test',
      password: secret(),
      role: 'creator',
    }).expect(201)
    const login = await post('/me/social/login', { provider: 'youtube' }).expect(200)
    const consent = new URL(login.body.data.url)
    expect(consent.hostname).toBe('accounts.google.com')
    const back = 'http://localhost:4176/api/v1/me/social/return/youtube'
    expect(consent.searchParams.get('redirect_uri')).toBe(back)
    network
      .mockResolvedValueOnce(
        Response.json({ access_token: secret(), refresh_token: secret(), token_type: 'Bearer' }),
      )
      .mockResolvedValueOnce(
        Response.json({
          pageInfo: { totalResults: 1 },
          items: [
            {
              id: channel,
              snippet: { title: 'Real channel' },
              statistics: { subscriberCount: '42', hiddenSubscriberCount: false },
            },
          ],
        }),
      )
    const state = consent.searchParams.get('state')
    const returned = await agent.get('/api/v1/me/social/return/youtube').query({ state, code: 'granted' })
    expect(returned.headers.location).toBe('/connect?result=review')
    const pending = await post('/me/social/pending', {}).expect(200)
    network
      .mockResolvedValueOnce(Response.json({ access_token: secret(), token_type: 'Bearer' }))
      .mockResolvedValueOnce(Response.json({ pageInfo: { totalResults: 1 }, items: [{ id: channel }] }))
    const linked = await post('/me/social/connect', {
      id: pending.body.data.id,
      choice: 0,
      visible: false,
    }).expect(200)
    expect(linked.body.data.social).toEqual({ practice: false, instagram: false, youtube: true })
    expect(linked.body.data.connections).toMatchObject([
      { label: 'Real channel', audience: 42, practice: false, method: 'youtube' },
    ])
  } finally {
    await service.settled()
    service.close()
  }
})

it('keeps sample accounts simulated beside a member who connects through Google', async () => {
  const config = settings({ ...local, FEATFOLK_DEMO: '1' }, [])
  const service = createApp({ ...config, database: ':memory:', rateLimit: false })
  const visitor = (agent = request.agent(service.app)) => ({
    agent,
    post: (path: string, body: object) =>
      agent
        .post('/api/v1' + path)
        .set('X-Featfolk', '1')
        .send(body),
    state: async () => (await agent.get('/api/v1/state').expect(200)).body.data,
  })
  try {
    const live = { practice: false, instagram: false, youtube: true }
    const guest = visitor()
    const before = await guest.state()
    expect(before.social).toEqual(live)

    const sample = visitor()
    const profile = before.demoOptions.find((p: { role: string }) => p.role === 'creator')
    const entered = await sample.post('/auth/demo', { profileId: profile.id }).expect(200)
    expect(entered.body.data.social).toMatchObject({ practice: true, instagram: true, youtube: true })
    const dm = await sample.post('/me/social/dm', { username: 'made.up' }).expect(200)
    expect(dm.body.data.code).toMatch(/^TRY-/)
    const review = await sample.post('/me/social/login', { provider: 'youtube' }).expect(200)
    const linked = await sample
      .post('/me/social/connect', { id: review.body.data.id, choice: 0, visible: true })
      .expect(200)
    expect(linked.body.data.connections).toMatchObject([{ practice: true, url: null }])

    const member = visitor()
    const joined = await member
      .post('/auth/register', {
        name: 'Local Maker',
        email: 'maker@example.test',
        password: secret(),
        role: 'creator',
      })
      .expect(201)
    expect(joined.body.data.social).toEqual(live)
    await member.post('/me/social/login', { provider: 'instagram' }).expect(503)
    await member.post('/me/social/dm', { username: 'made.up' }).expect(503)
    await member.post('/me/social/practice', { id: review.body.data.id }).expect(403)
    const login = await member.post('/me/social/login', { provider: 'youtube' }).expect(200)
    expect(new URL(login.body.data.url).hostname).toBe('accounts.google.com')

    // A made-up link never reaches someone who could mistake it for a checked one.
    for (const who of [guest, member]) {
      const seen = (await who.state()).profiles.find((p: { id: string }) => p.id === profile.id)
      expect(seen).toBeDefined()
      expect(seen.socials).toBeUndefined()
    }
    expect(
      (await sample.state()).profiles.find((p: { id: string }) => p.id === profile.id).socials,
    ).toHaveLength(1)
    const forged = await sample.agent.get('/api/v1/me/social/return/youtube').query({ state: 'x', code: 'y' })
    expect(forged.headers.location).toBe('/connect?result=expired')
    expect(network).not.toHaveBeenCalled()
  } finally {
    await service.settled()
    service.close()
  }
})

it('creates the private key file once, keeps the generated key, and names what is still blank', () => {
  const file = join(folder, '.env.youtube')
  expect(localKeys(file)).toEqual(['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'])
  const first = readFileSync(file, 'utf8')
  expect(first).toMatch(/^FEATFOLK_SOCIAL_KEY=[a-f0-9]{64}$/m)
  expect(localKeys(file)).toHaveLength(2)
  expect(readFileSync(file, 'utf8')).toBe(first)
})
