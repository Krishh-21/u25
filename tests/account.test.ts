import { randomBytes } from 'node:crypto'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import type { AccountExport } from '../shared/contracts.ts'

const token = () => randomBytes(18).toString('hex')
const password = token()
const signup = { name: 'Lakmé Town', role: 'brand', email: 'office@example.test', password }
const headers = { 'X-Featfolk': '1' }
const api = '/api/v1/'
const codeShape = /^([A-F0-9]{4}-){7}[A-F0-9]{4}$/
let service: ReturnType<typeof createApp>
let client: ReturnType<typeof request.agent>
beforeEach(() => {
  service = createApp({ database: ':memory:', demo: true, rateLimit: false })
  client = request.agent(service.app)
})
afterEach(() => service.close())
const register = () =>
  client
    .post(api + 'auth/register')
    .set(headers)
    .send(signup)
    .expect(201)
const issue = (current = password) =>
  client
    .post(api + 'auth/recovery-code')
    .set(headers)
    .send({ current })
const recover = (code: string, next: string, role = signup.role, email = signup.email) =>
  request(service.app)
    .post(api + 'auth/recover')
    .set(headers)
    .send({ code, password: next, role, email })
const download = (current = password) =>
  client
    .post(api + 'me/export')
    .set(headers)
    .send({ current })
const logIn = (pw: string) =>
  client
    .post(api + 'auth/login')
    .set(headers)
    .send({ email: signup.email, role: signup.role, password: pw })

describe('One-use recovery', () => {
  it('only issues codes to members who know their current password and keeps codes private', async () => {
    await issue().expect(401)
    await client
      .post(api + 'auth/demo')
      .set(headers)
      .send({ profileId: 'sample_tara' })
      .expect(200)
    await issue().expect(403)
    await download().expect(403)
    const initial = await register()
    expect(initial.body.data.recoveryReady).toBe(false)
    await issue('unknown').expect(401)
    const result = await issue().expect(200)
    expect(result.headers['cache-control']).toContain('no-store')
    expect(result.body.data.code).toMatch(codeShape)
    expect(Object.keys(result.body.data)).toEqual(['code'])
    const fresh = await client.get(api + 'state')
    expect(fresh.body.data.recoveryReady).toBe(true)
    expect(fresh.text).not.toContain(result.body.data.code)
    const visitor = await request(service.app).get(api + 'state')
    expect(visitor.body.data.recoveryReady).toBeUndefined()
    expect(visitor.text).not.toContain(result.body.data.code)
  })

  it('rotates saved codes, requires the matching role and invalidates every session on recovery', async () => {
    await register()
    const device = request.agent(service.app)
    await device
      .post(api + 'auth/login')
      .set(headers)
      .send({ email: signup.email, password, role: 'brand' })
      .expect(200)
    const first = (await issue()).body.data.code
    const current = (await issue()).body.data.code
    expect(current).not.toBe(first)
    const replacement = token()
    const expired = await recover(first, replacement).expect(401)
    const wrongRole = await recover(current, replacement, 'creator').expect(401)
    const unknown = await recover(current, replacement, 'brand', 'nobody@example.test').expect(401)
    expect(expired.body).toEqual(unknown.body)
    expect(expired.body).toEqual(wrongRole.body)
    await recover(current, 'tiny').expect(400)
    const reset = await recover(current.toLowerCase().replaceAll('-', ' '), replacement).expect(200)
    const next = reset.body.data.code
    expect(next).toMatch(codeShape)
    expect(next).not.toBe(current)
    expect(reset.headers['set-cookie']).toBeUndefined()
    for (const session of [client, device]) {
      expect((await session.get(api + 'state')).body.data.me).toBeNull()
    }
    await recover(current, token()).expect(401)
    await logIn(password).expect(401)
    await logIn(replacement).expect(200)
    await recover(next, token()).expect(200)
  })

  it('redeems the same code once even when submitted in parallel', async () => {
    await register()
    const code = (await issue().expect(200)).body.data.code
    const next = [token(), token()]
    const attempts = await Promise.all(next.map((pw) => recover(code, pw)))
    expect(attempts.map((r) => r.status).sort()).toEqual([200, 401])
    await logIn(next[attempts.findIndex((r) => r.status === 200)]).expect(200)
  })

  it('revokes earlier recovery codes on a normal password change', async () => {
    await register()
    const code = (await issue().expect(200)).body.data.code
    const changed = await client
      .put(api + 'auth/password')
      .set(headers)
      .send({ current: password, password: token() })
      .expect(200)
    expect(changed.body.data.recoveryReady).toBe(false)
    await recover(code, token()).expect(401)
  })
})

it('provides just the signed-in member’s records after a fresh password check', async () => {
  await download().expect(401)
  const member = (await register()).body.data.me.id
  await download('incorrect').expect(401)
  const code = (await issue().expect(200)).body.data.code
  await client
    .patch(api + 'me')
    .set(headers)
    .send({ published: true, headline: 'Creative team', city: 'Pune', categories: ['Art'] })
    .expect(200)
  const terms = {
    mode: 'gift',
    due: '2035-01-17',
    posting: false,
    work: '',
    payment: '',
    rights: '',
    credit: '',
    revisions: 0,
    fee: 0,
    currency: 'INR',
    perk: 'A workbook by post.',
  }
  await client
    .post(api + 'briefs')
    .set(headers)
    .send({
      title: 'Try our journal',
      category: 'Art',
      description: 'Request a small print journal',
      location: 'Mumbai',
      image: '',
      remote: true,
      languages: [],
      terms,
      deadline: '2035-01-15',
    })
    .expect(201)
  await client
    .post(api + 'collabs')
    .set(headers)
    .send({
      title: 'A workbook',
      recipientId: 'sample_dev',
      makerId: 'sample_dev',
      terms: {
        ...terms,
        mode: 'paid',
        perk: '',
        work: 'Plan a shoot',
        fee: 50,
        payment: 'on delivery',
        rights: 'Portfolio only',
      },
      message: 'For our journal.',
    })
    .expect(201)
  await client
    .put(api + 'saved/sample_tara')
    .set(headers)
    .expect(200)
  await client
    .post(api + 'reports')
    .set(headers)
    .send({ profileId: 'sample_kabir', reason: 'Test reason for a report.' })
    .expect(201)
  await client
    .put(api + 'blocks/sample_kabir')
    .set(headers)
    .expect(200)
  const result = await download().expect(200)
  const data: AccountExport = result.body.data
  expect(result.headers['cache-control']).toContain('no-store')
  expect(data).toMatchObject({
    format: 'featfolk-account-v1',
    email: signup.email,
    profile: { id: member },
    saved: ['sample_tara'],
    blocked: ['sample_kabir'],
    reports: [{ profileId: 'sample_kabir', reason: 'Test reason for a report.' }],
  })
  expect(data.briefs).toHaveLength(1)
  expect(data.collabs).toHaveLength(1)
  expect(data.collabs[0].history[0].text).toBe('For our journal.')
  expect(data.briefs[0].ownerId).toBe(member)
  for (const secret of [
    code,
    password,
    'scrypt',
    'digest',
    'Rooftop portrait exchange',
    'Streetwear in motion',
  ]) {
    expect(result.text).not.toContain(secret)
  }
})

it('retains unchanged original sample choices without exposing hidden profile drafts', async () => {
  await client
    .post(api + 'auth/demo')
    .set(headers)
    .send({ profileId: 'sample_tara' })
    .expect(200)
  await client
    .patch(api + 'me')
    .set(headers)
    .send({ published: false, name: 'Only a draft', city: 'New city' })
    .expect(200)
  const guest = await request(service.app)
    .get(api + 'state')
    .expect(200)
  expect(guest.text).not.toContain('Only a draft')
  expect(guest.body.data.demoOptions).toContainEqual(
    expect.objectContaining({ name: 'Tara Mehta', id: 'sample_tara', city: 'Mumbai' }),
  )
  expect(guest.body.data.profiles).not.toContainEqual(expect.objectContaining({ id: 'sample_tara' }))
  const members = createApp({ database: ':memory:' })
  try {
    const response = await request(members.app).get(api + 'state')
    expect(response.body.data.demoOptions).toBeUndefined()
  } finally {
    members.close()
  }
})
