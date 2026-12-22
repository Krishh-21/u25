import request from 'supertest'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.ts'
import type { SocialDm, SocialReview } from '../shared/contracts.ts'

const path = '/api/v1/me/social/'
const state = '/api/v1/state'
const running: ReturnType<typeof createApp>[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const app of running.splice(0)) app.close()
})

async function practice() {
  const app = createApp({ database: ':memory:', demo: true, rateLimit: false })
  running.push(app)
  const visitor = request(app.app)
  const agent = async (profileId: string) => {
    const browser = request.agent(app.app)
    await browser.post('/api/v1/auth/demo').set('X-Featfolk', '1').send({ profileId }).expect(200)
    return {
      post: (route: string, data: object = {}) =>
        browser
          .post(path + route)
          .set('X-Featfolk', '1')
          .send(data),
      browser,
    }
  }
  const creator = await agent('sample_tara')
  const brand = await agent('sample_goodform')
  return { visitor, creator, brand, agent }
}

it('requires a signed-in member, same-origin intent and current actor and keeps disabled sites honest', async () => {
  const { visitor, creator } = await practice()
  const { social, connections } = (await visitor.get(state)).body.data
  expect(social).toMatchObject({ practice: true, instagram: true, youtube: true, dm: { url: null } })
  expect(connections).toBeUndefined()
  await visitor
    .post(path + 'pending')
    .set('X-Featfolk', '1')
    .expect(401)
  await creator.browser
    .post(path + 'dm')
    .send({ username: 'alice' })
    .expect(403)
  await creator.post('dm', { username: 'alice' }).set('Origin', 'https://outside.example.test').expect(403)
  await creator.post('dm', { username: 'alice' }).set('X-Featfolk-Actor', 'sample_goodform').expect(409)
  const blank = createApp({ database: ':memory:', rateLimit: false })
  running.push(blank)
  expect((await request(blank.app).get(state)).body.data.social).toEqual({
    practice: false,
    instagram: false,
    youtube: false,
  })
})

it('accepts a normalized handle, requires evidence and review, and only shares a practice badge after opt in', async () => {
  const {
    creator: { post, browser },
    brand,
    visitor,
  } = await practice()
  const started = await post('dm', { username: 'https://www.instagram.com/Little.Studio/?ref=story' }).expect(
    200,
  )
  const dm: SocialDm = started.body.data
  expect(dm).toMatchObject({ kind: 'dm', handle: '@little.studio', received: false })
  expect(dm.code).toBeTruthy()
  expect(started.headers['cache-control']).toBe('no-store')
  expect((await post('pending')).body.data).toEqual(dm)
  expect((await brand.post('pending')).body.data).toBeNull()
  expect((await browser.get(state)).text).not.toContain(dm.code)
  const id = dm.id
  await brand.post('practice', { id }).expect(410)
  expect((await post('verify', { id }).expect(409)).body.error.code).toBe('DM_WAITING')
  await post('verify', { id, received: true }).expect(400)
  await post('connect', { id, choice: 0, visible: true }).expect(410)
  expect((await post('practice', { id })).body.data.received).toBe(true)
  const review: SocialReview = (await post('verify', { id }).expect(200)).body.data
  expect(review).toMatchObject({
    kind: 'review',
    method: 'dm',
    choices: [{ provider: 'instagram', label: dm.handle, url: null }],
  })
  expect(JSON.stringify(review)).not.toContain(dm.code)
  expect((await post('pending')).body.data).toEqual(review)
  await post('connect', { id: review.id, choice: 1, visible: false }).expect(400)
  await post('connect', { id: review.id, choice: 0, visible: false, subject: 'invented' }).expect(400)
  const confirmed = (await post('connect', { id: review.id, choice: 0, visible: false }).expect(200)).body
    .data
  expect(confirmed.me.checked).toBeUndefined()
  const [link] = confirmed.connections
  expect(link).toMatchObject({ method: 'dm', practice: true, visible: false, url: null, label: dm.handle })
  expect(Date.parse(link.expiresAt) - Date.parse(link.checkedAt)).toBe(28 * 86400000)
  expect((await post('pending')).body.data).toBeNull()
  expect((await visitor.get(state)).text).not.toContain(dm.handle)
  await post('connect', { id: review.id, choice: 0, visible: true }).expect(410)
  await brand.post('visibility', { id: link.id, visible: true }).expect(404)
  await brand.post('disconnect', { id: link.id }).expect(404)
  await post('visibility', { id: link.id, visible: true }).expect(200)
  const profile = async () =>
    (await visitor.get(state)).body.data.profiles.find((p: { id: string }) => p.id === 'sample_tara')
  const [badge] = (await profile()).socials
  expect(badge).toEqual({
    provider: 'instagram',
    label: dm.handle,
    url: null,
    practice: true,
    checkedAt: link.checkedAt,
    expiresAt: link.expiresAt,
  })
  await browser
    .patch('/api/v1/me')
    .set('X-Featfolk', '1')
    .send({ socials: [badge] })
    .expect(400)
  await browser.patch('/api/v1/me').set('X-Featfolk', '1').send({ published: false }).expect(200)
  expect(await profile()).toBeUndefined()
  expect((await browser.get(state)).body.data.me.socials).toBeUndefined()
  await post('visibility', { id: link.id, visible: false }).expect(200)
  expect((await post('disconnect', { id: link.id })).body.data.connections).toEqual([])
  await post('disconnect', { id: link.id }).expect(404)
})

it('supports both roles and both login choices without a provider or an automatic public link', async () => {
  const {
    brand: { post },
    visitor,
  } = await practice()
  const fetch = vi.spyOn(globalThis, 'fetch')
  for (const [index, provider] of ['instagram', 'youtube'].entries()) {
    const review: SocialReview = (await post('login', { provider }).expect(200)).body.data
    expect(review).toMatchObject({ kind: 'review', method: provider })
    expect(review.choices[0]).toMatchObject({ url: null, provider })
    expect((await visitor.get(state)).text).not.toContain(review.choices[0].label)
    await post('connect', { id: review.id, choice: 0 }).expect(400)
    const response = await post('connect', { id: review.id, choice: 0, visible: true }).expect(200)
    expect(response.body.data.connections).toHaveLength(index + 1)
    expect(response.body.data.me.socials).toHaveLength(index + 1)
    expect((await post('login', { provider }).expect(409)).body.error.code).toBe('SOCIAL_CONFLICT')
  }
  await post('dm', { username: 'other' }).expect(409)
  expect(fetch).not.toHaveBeenCalled()
})

it('retires replaced, cancelled and expired codes and binds each one to the requesting session', async () => {
  const { creator, agent } = await practice()
  const { post } = creator
  const second = await agent('sample_tara')
  const first = (await post('dm', { username: 'test.first' })).body.data
  expect((await second.post('pending')).body.data).toBeNull()
  await second.post('verify', { id: first.id }).expect(410)
  const next = (await post('dm', { username: 'test.second' })).body.data
  await post('cancel', { id: first.id }).expect(410)
  await post('practice', { id: first.id }).expect(410)
  expect(next.code).not.toBe(first.code)
  await post('cancel', { id: next.id }).expect(200)
  expect((await post('pending')).body.data).toBeNull()
  const last = (await post('dm', { username: 'third' })).body.data
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 600_001)
  expect((await post('pending')).body.data).toBeNull()
  expect((await post('practice', { id: last.id }).expect(410)).body.error.code).toBe('SOCIAL_EXPIRED')
  await creator.browser
    .post('/api/v1/auth/demo')
    .set('X-Featfolk', '1')
    .send({ profileId: 'sample_goodform' })
    .expect(200)
  expect((await post('pending')).body.data).toBeNull()
})

it('cannot attach a handle twice even with different case, and expires public checks before returning a cached snapshot', async () => {
  const { creator, brand, visitor } = await practice()
  const prepare = async (who: typeof creator, username: string) => {
    const { id } = (await who.post('dm', { username })).body.data
    await who.post('practice', { id }).expect(200)
    return (await who.post('verify', { id })).body.data.id
  }
  const first = await prepare(creator, 'test.space')
  const other = await prepare(brand, '@Test.Space')
  await creator.post('connect', { id: first, choice: 0, visible: true }).expect(200)
  expect(
    (await brand.post('connect', { id: other, choice: 0, visible: true }).expect(409)).body.error.code,
  ).toBe('SOCIAL_CONFLICT')
  const before = await visitor.get(state)
  expect(before.text).toContain('@test.space')
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 28 * 86400000 + 1)
  const after = await visitor.get(state).set('If-None-Match', before.headers.etag).expect(200)
  expect(after.text).not.toContain('@test.space')
})

it('rejects unsafe input, stale confirmation and excess proof starts', async () => {
  const {
    creator: { post },
    agent,
  } = await practice()
  await post('login', { provider: 'other' }).expect(400)
  await post('dm', { username: 'https://instagram.com.evil.test/bob' }).expect(400)
  const another = await agent('sample_tara')
  const review = (await post('login', { provider: 'youtube' })).body.data
  const late = (await another.post('login', { provider: 'youtube' })).body.data
  const snap = (await post('connect', { id: review.id, choice: 0, visible: false })).body.data
  await post('disconnect', { id: snap.connections[0].id }).expect(200)
  await another.post('connect', { id: late.id, choice: 0, visible: true }).expect(410)
  for (let i = 0; i < 10; i++) await post('dm', { username: 'studio' }).expect(200)
  await post('dm', { username: 'studio' }).expect(429)
})
