import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { api, expectMember } from '../shared/api.ts'
import { createApp } from '../server/app.ts'
import { editProfile } from '../server/people/profiles.ts'
import { openStore } from '../server/db/store.ts'

afterEach(() => {
  expectMember(null)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('reuses the last response only for an explicitly validated state and forgets it across writes or account changes', async () => {
  const data = { me: { id: 'p1' }, email: 'private@example.test' }
  const response = () => Response.json({ success: true, data }, { headers: { ETag: '"first"' } })
  const fn = vi
    .fn()
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(new Response(null, { status: 304 }))
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(response())
    .mockResolvedValueOnce(response())
  vi.stubGlobal('fetch', fn)
  expectMember('p1')
  const first = await api.state()
  expect(await api.state()).toEqual(first)
  expect(fn.mock.calls[1][1].headers['If-None-Match']).toBe('"first"')
  await api.edit({ published: false })
  await api.state()
  expect(fn.mock.calls[3][1].headers['If-None-Match']).toBeUndefined()
  expectMember('p2')
  await api.state()
  expect(fn.mock.calls[4][1].headers['If-None-Match']).toBeUndefined()
})
it('does not expose a late private body after the visible account changes', async () => {
  const answer = (id: string) =>
    Response.json({ success: true, data: { me: { id } } }, { headers: { ETag: '"' + id + '"' } })
  const first = Promise.withResolvers<Response>()
  const fn = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce(answer('second'))
  vi.stubGlobal('fetch', fn)
  expectMember('first')
  const pending = api.state()
  expectMember('second')
  first.resolve(answer('first'))
  expect((await pending).me?.id).toBe('second')
})
it('ignores an out-of-order state body and uses the newest successful validation', async () => {
  const answer = (id: string) =>
    Response.json({ success: true, data: { me: { id } } }, { headers: { ETag: '"' + id + '"' } })
  const first = Promise.withResolvers<Response>()
  const fn = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(answer('second'))
    .mockResolvedValueOnce(new Response(null, { status: 304 }))
  vi.stubGlobal('fetch', fn)
  expectMember('first')
  const pending = api.state()
  expect((await api.state()).me?.id).toBe('second')
  first.resolve(answer('first'))
  expect((await pending).me?.id).toBe('second')
  expect((await api.state()).me?.id).toBe('second')
  expect(fn.mock.calls[2][1].headers['If-None-Match']).toBe('"second"')
})
it('does not use an older private response if the signed-in actor changed during validation', async () => {
  const fn = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ success: true, data: { me: { id: 'p1' } } }, { headers: { ETag: '"first"' } }),
    )
    .mockImplementationOnce(async () => {
      expectMember(null)
      return new Response(null, { status: 304 })
    })
    .mockResolvedValueOnce(Response.json({ success: true, data: { me: null } }))
  vi.stubGlobal('fetch', fn)
  expectMember('p1')
  await api.state()
  expect((await api.state()).me).toBeNull()
  expect(fn).toHaveBeenCalledTimes(3)
})
it('revalidates after a session switch, outside edits, a new India date and a restart', async () => {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'featfolk-refresh-'))
  const database = join(dir.path, 'db.sqlite')
  const serve = () => createApp({ database, demo: true, rateLimit: false })
  let service = serve()
  try {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2034-01-01T18:29:00Z') })
    const alice = request.agent(service.app)
    const guest = await alice.get('/api/v1/state').expect(200)
    const tag = guest.headers.etag
    expect(tag).toBeTruthy()
    expect(guest.headers['cache-control']).toContain('no-store')
    expect(guest.headers.vary).toContain('Cookie')
    const state = (value: string) => alice.get('/api/v1/state').set('If-None-Match', value)
    await state(tag).expect(304, '')
    await alice
      .post('/api/v1/auth/demo')
      .set('X-Featfolk', '1')
      .send({ profileId: 'sample_tara' })
      .expect(200)
    const member = await state(tag).expect(200)
    const token = member.headers.etag
    expect(token).not.toContain('tara')
    await state(token).expect(304)
    await request(service.app).get('/api/v1/state').set('If-None-Match', token).expect(200)
    vi.advanceTimersByTime(120_000)
    const tomorrow = (await state(token).expect(200)).headers.etag
    await state(tomorrow).expect(304)
    const admin = openStore(database, true)
    try {
      editProfile(admin, 'sample_tara', { headline: 'Operator-assisted edit' })
    } finally {
      admin.close()
    }
    const changed = await state(tomorrow).expect(200)
    expect(changed.body.data.me.headline).toBe('Operator-assisted edit')
    await alice.patch('/api/v1/me').set('X-Featfolk', '1').send({ published: false }).expect(200)
    await state(changed.headers.etag).expect(200)
    await alice.post('/api/v1/auth/logout').set('X-Featfolk', '1').expect(200)
    const signedOut = await state(changed.headers.etag).expect(200)
    service.close()
    service = serve()
    await request(service.app).get('/api/v1/state').set('If-None-Match', signedOut.headers.etag).expect(200)
  } finally {
    service.close()
    dir.remove()
  }
})
