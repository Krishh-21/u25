import { afterEach, beforeEach, expect, it } from 'vitest'
import request from 'supertest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/app.ts'
import { mailHarness, secret } from './launch-fixture.ts'

let site: ReturnType<typeof createApp>
let client: ReturnType<typeof request.agent>
let mail: ReturnType<typeof mailHarness>
const login = { role: 'creator', email: 'member@example.test', password: secret() }
const info = { name: 'Member test', adult: true, policyVersion: 'release-1', ...login }
const root = '/api/v1/'
const headers = { 'X-Featfolk': '1' }
const send = (url: string, data: unknown, agent = client) =>
  agent
    .post(root + url)
    .set(headers)
    .send(data as object)
const issue = async (purpose = 'signup', role = login.role, email = login.email) => {
  await send('auth/email-code', { role, email, purpose }).expect(202, {
    success: true,
    data: { requested: true },
  })
  await site.flush()
  return mail.messages.at(-1)?.code
}
const enroll = async () => {
  const emailCode = await issue()
  return (await send('auth/register', { ...info, emailCode }).expect(201)).body.data
}
beforeEach(() => {
  mail = mailHarness()
  site = createApp({ database: ':memory:', launch: mail.launch, rateLimit: false })
  client = request.agent(site.app)
})
afterEach(() => site.close())

it('requires a matching proof and current adult consent before creating a member', async () => {
  const visitor = (await client.get(root + 'state')).body.data
  expect(visitor).toMatchObject({ site: mail.launch.site, me: null, demoEnabled: false })
  expect(JSON.stringify(visitor)).not.toMatch(/verified|mailKey|cases|password|gateway/i)
  const emailCode = await issue()
  expect(emailCode).toMatch(/^\d{8}$/)
  await send('auth/register', info).expect(400)
  for (const change of [{ adult: false }, { password: 'twelve-chars' }, { policyVersion: 'old' }]) {
    await send('auth/register', { ...info, emailCode, ...change }).expect(400)
  }
  await send('auth/register', { ...info, emailCode, role: 'brand' }).expect(401)
  const attempts = await Promise.all(
    [1, 2].map(() => send('auth/register', { ...info, emailCode }, request.agent(site.app))),
  )
  expect(attempts.map((a) => a.status).sort()).toEqual([201, 401])
  const data = attempts.find((a) => a.status === 201)!.body.data
  expect(data).toMatchObject({
    emailVerified: true,
    termsAccepted: true,
    me: { published: false, role: 'creator' },
    cases: [],
  })
  expect(JSON.stringify(data)).not.toContain(emailCode!)
  const seen = mail.messages.length
  await issue('reset', 'brand')
  expect(mail.messages).toHaveLength(seen)
  await send('auth/login', login).expect(200)
  await send('auth/demo', { profileId: 'sample_tara' }).expect(404)
})
it('resets by email exactly once and retires password, old sessions and saved recovery codes', async () => {
  await enroll()
  const saved = (await send('auth/recovery-code', { current: login.password }).expect(200)).body.data.code
  const other = request.agent(site.app)
  await send('auth/login', login, other).expect(200)
  const code = await issue('reset')
  const password = secret()
  const reset = { ...login, code, password }
  await send('auth/reset-email', reset).expect(409)
  await send('auth/logout', {}).expect(200)
  await send('auth/reset-email', { ...reset, password: 'short' }).expect(400)
  await send('auth/reset-email', reset).expect(200, { success: true, data: { changed: true } })
  await send('auth/reset-email', reset).expect(401)
  for (const browser of [client, other]) expect((await browser.get(root + 'state')).body.data.me).toBeNull()
  await send('auth/login', login).expect(401)
  await send('auth/recover', { ...login, code: saved }).expect(401)
  const session = await send('auth/login', { ...login, password }).expect(200)
  expect(session.body.data.recoveryReady).toBe(false)
  await site.flush()
  expect(mail.messages.map((m) => m.kind)).toEqual(['signup', 'recovery', 'reset', 'password'])
})
it('invalidates outstanding email proofs on password or recovery changes', async () => {
  await enroll()
  const code = await issue('reset')
  const password = secret()
  const change = (password: string) =>
    client
      .put(root + 'auth/password')
      .set(headers)
      .send({ current: login.password, password })
  await change('short').expect(400)
  await change(password).expect(200)
  await send('auth/reset-email', { ...login, code, password: secret() }, request.agent(site.app)).expect(401)
  const first = (await send('auth/recovery-code', { current: password })).body.data.code
  await send('auth/recover', { ...login, code: first }).expect(409)
  await send('auth/logout', {}).expect(200)
  await send('auth/recover', { ...login, code: first, password: 'short' }).expect(400)
  const updated = await send('auth/recover', { ...login, code: first }).expect(200)
  expect(updated.body.data.code).not.toEqual(first)
  await site.flush()
  expect(mail.messages.map((m) => m.kind)).toEqual(['signup', 'reset', 'password', 'recovery', 'password'])
})
it('quarantines unverified pilot profiles and sessions, then requires verification and current terms', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'featfolk-rollout-'))
  const database = join(dir, 'members.sqlite')
  const pilot = createApp({ database, rateLimit: false })
  try {
    const first = request.agent(pilot.app)
    const cookie = (
      await send('auth/register', { ...login, name: 'Member from pilot' }, first).expect(201)
    ).get('Set-Cookie')![0]
    await first
      .patch(root + 'me')
      .set(headers)
      .send({ published: true, remote: true, headline: 'Test headline', categories: ['Demo'] })
      .expect(200)
    pilot.close()
    site.close()
    site = createApp({ database, launch: mail.launch, rateLimit: false })
    client = request.agent(site.app)
    const after = (await client.get(root + 'state').set('Cookie', cookie.split(';')[0])).body.data
    expect(after.me).toBeNull()
    expect(after.profiles).toHaveLength(0)
    const stranger = request.agent(site.app)
    await send(
      'auth/email-code',
      { role: login.role, email: login.email, purpose: 'reset' },
      stranger,
    ).expect(202)
    await site.flush()
    expect(mail.messages).toHaveLength(0)
    expect((await send('auth/login', login).expect(403)).body.error.code).toBe('EMAIL_REQUIRED')
    const password = secret()
    const code = await issue('reset')
    expect(code).toMatch(/^\d{8}$/)
    await send('auth/reset-email', { ...login, code, password }, stranger).expect(401)
    await send('auth/reset-email', { ...login, code, password }).expect(200)
    const returning = (await send('auth/login', { ...login, password }).expect(200)).body.data
    expect(returning).toMatchObject({ me: { published: false }, emailVerified: true, termsAccepted: false })
    await client
      .patch(root + 'me')
      .set(headers)
      .send({ published: true })
      .expect(403)
    await send('me/terms', { policyVersion: 'stale', adult: true }).expect(400)
    const accepted = await send('me/terms', { policyVersion: info.policyVersion, adult: true }).expect(200)
    expect(accepted.body.data.termsAccepted).toBe(true)
    await client
      .patch(root + 'me')
      .set(headers)
      .send({ published: true })
      .expect(200)
    const exported = await send('me/export', { current: password }).expect(200)
    expect(exported.body.data.consent).toMatchObject([{ policyVersion: info.policyVersion }])
    expect(exported.body.data.emailVerifiedAt).toBeTruthy()
    expect(() => createApp({ database })).toThrow(/protected/)
  } finally {
    try {
      pilot.close()
    } catch {
      /* previously closed */
    }
    site.close()
    site = createApp({ database: ':memory:' })
    rmSync(dir, { recursive: true, force: true })
  }
})
it('keeps verification unavailable in sample mode and rejects misconfigured gateways', async () => {
  await send('auth/email-code', { email: 'person@example.org', purpose: 'signup', role: 'creator' }).expect(
    400,
  )
  expect(() => createApp({ demo: true, database: ':memory:', launch: mail.launch })).toThrow()
  expect(() =>
    createApp({
      database: ':memory:',
      launch: { ...mail.launch, site: { ...mail.launch.site, payments: 'live' } },
    }),
  ).toThrow()
  const practice = createApp({ demo: true, database: ':memory:' })
  try {
    await send('auth/email-code', {}, request.agent(practice.app)).expect(404)
  } finally {
    practice.close()
  }
})
