import { randomBytes } from 'node:crypto'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../server/app.ts'
import { runOperation } from '../server/db/commands.ts'
import { checkoutHarness, mailHarness, secret } from './launch-fixture.ts'
import { openStore } from '../server/db/store.ts'
import type { Role } from '../shared/contracts.ts'

let dir: ReturnType<typeof mkdtempDisposableSync>
let database: string
let service: ReturnType<typeof createApp>
let mail: ReturnType<typeof mailHarness>
const route = '/api/v1/'
const header = { 'X-Featfolk': '1' }
const source = 'https://work.example.test/photo'
const password = secret()
const current = { current: password }
const signup = async (role: Role) => {
  const client = request.agent(service.app)
  const post = (path: string, body: object) =>
    client
      .post(route + path)
      .set(header)
      .send(body)
  const edit = (body: object) =>
    client
      .patch(route + 'me')
      .set(header)
      .send(body)
  const state = async () => (await client.get(route + 'state')).body.data
  const email = role + randomBytes(5).toString('hex') + '@example.test'
  await post('auth/email-code', { email, role, purpose: 'signup' }).expect(202)
  await service.flush()
  const emailCode = mail.messages.at(-1)?.code
  const account = await post('auth/register', {
    email,
    role,
    emailCode,
    password,
    name: 'Test ' + role,
    adult: true,
    policyVersion: 'release-1',
  }).expect(201)
  await edit({
    published: true,
    links: [source],
    headline: 'Demonstration profile',
    categories: ['Music'],
    remote: true,
  }).expect(200)
  return { client, post, edit, state, id: account.body.data.me.id, email }
}
const ops = (...args: string[]) => runOperation({ database, demo: false, launch: mail.launch }, args)
beforeEach(() => {
  dir = mkdtempDisposableSync(join(tmpdir(), 'featfolk-trust-'))
  database = join(dir.path, 'users.sqlite')
  mail = mailHarness()
  service = createApp({ database, launch: mail.launch, rateLimit: false })
})
afterEach(() => {
  service.close()
  dir.remove()
})

it('allows reviewed closure of frozen work without public notes, new contact or invented member decisions', async () => {
  const author = await signup('creator')
  const partner = await signup('brand')
  const item = await author
    .post('collabs', {
      recipientId: partner.id,
      makerId: author.id,
      title: 'Studio visit',
      message: 'Tell a story',
      terms: {
        mode: 'unpaid',
        currency: 'INR',
        fee: 0,
        work: 'Photo story',
        payment: '',
        rights: 'One post',
        credit: 'By the maker',
        perk: '',
        due: '2035-06-30',
        revisions: 0,
        posting: false,
      },
    })
    .expect(201)
  const collabId = item.body.data.collabs[0].id
  await partner.post('collabs/' + collabId + '/events', { version: 1, action: 'accept' }).expect(200)
  await partner.client
    .put(route + 'blocks/' + author.id)
    .set(header)
    .expect(200)
  const report = await author
    .post('reports', { profileId: partner.id, collabId, reason: 'Please close this frozen project.' })
    .expect(201)
  const note = 'Private safety review concluded that work cannot continue.'
  await ops('trust', 'close-work', report.body.data.reportReference, note)
  for (const member of [author, partner]) {
    const state = await member.state()
    expect(state.collabs[0]).toMatchObject({ stage: 'cancelled', closedByOperator: true, blocked: true })
    expect(state.collabs[0].history).toHaveLength(2)
    expect(JSON.stringify(state)).not.toContain(note)
    expect((await member.post('me/export', current)).text).not.toContain(note)
  }
  await author.post('me/close', current).expect(200)
})

it('protects a member’s ability to hide, contact support or export before accepting updated terms', async () => {
  const account = await signup('creator')
  service.close()
  mail.launch.site.policyVersion = 'release-2'
  service = createApp({ database, launch: mail.launch, rateLimit: false })
  const browser = request.agent(service.app)
  const post = (path: string, body: object) =>
    browser
      .post(route + path)
      .set(header)
      .send(body)
  const edit = (body: object) =>
    browser
      .patch(route + 'me')
      .set(header)
      .send(body)
  const returning = (
    await post('auth/login', { role: 'creator', email: account.email, password }).expect(200)
  ).body.data
  expect(returning.termsAccepted).toBe(false)
  await edit({ published: false, name: 'Other name' }).expect(403)
  await edit({ published: false }).expect(200)
  await edit({ published: true }).expect(403)
  await post('me/support', { topic: 'privacy', message: 'Can you help me close this account?' }).expect(201)
  const exported = (await post('me/export', current).expect(200)).body.data
  expect(exported.profile.published).toBe(false)
  expect(exported.consent).toHaveLength(1)
  await post('me/terms', { policyVersion: 'release-2', adult: true }).expect(200)
  expect((await post('me/export', current)).body.data.consent).toHaveLength(2)
})

it('permits one payer checkout on accepted INR delivery, preserves receipt ownership and supports reconciliation', async () => {
  service.close()
  const host = checkoutHarness()
  mail.launch.site.payments = 'test'
  const launch = { ...mail.launch, gateway: host.gateway }
  service = createApp({ database, launch, rateLimit: false })
  const maker = await signup('creator')
  const sponsor = await signup('brand')
  const outsider = await signup('brand')
  const proof = (await maker.post('me/check', { url: source }).expect(201)).body.data.check
  await ops('trust', 'approve', proof.id, proof.proof)
  await runOperation({ database, demo: false, launch }, [
    'payments',
    'link',
    maker.id,
    host.account,
    host.product,
  ])
  expect((await maker.state()).payoutLinked).toBe(true)
  const ask = await maker
    .post('collabs', {
      recipientId: sponsor.id,
      makerId: maker.id,
      title: 'Pilot video',
      message: 'One short film',
      terms: {
        mode: 'paid',
        currency: 'INR',
        fee: 8250.75,
        work: 'One film',
        payment: 'On delivery',
        rights: 'Organic reuse for 30 days',
        credit: 'By the maker',
        perk: '',
        due: '2035-06-30',
        revisions: 0,
        posting: true,
      },
    })
    .expect(201)
  const id = ask.body.data.collabs[0].id
  const path = 'collabs/' + id
  const events = path + '/events'
  const checkout = path + '/checkout'
  const refresh = path + '/payment/refresh'
  await sponsor.post(events, { version: 1, action: 'accept' }).expect(200)
  await maker.post('me/close', current).expect(409)
  await maker.post(events, { version: 2, action: 'submit', url: source }).expect(200)
  const finished = await sponsor.post(events, { version: 3, action: 'complete' }).expect(200)
  expect(finished.body.data.collabs[0].canCheckout).toBe(true)
  expect((await maker.state()).collabs[0].canCheckout).toBe(false)
  await maker.post(checkout, { version: 4 }).expect(403)
  await outsider.post(checkout, { version: 4 }).expect(404)
  await sponsor.post(checkout, { version: 3 }).expect(409)
  await sponsor.post(checkout, { version: 4 }).expect(200, { success: true, data: { url: host.url } })
  await sponsor.post(checkout, { version: 4 }).expect(200)
  expect(host.attempts()).toBe(1)
  await maker.post('me/close', current).expect(409)
  await maker.post(events, { version: 4, action: 'cash-received' }).expect(409)
  await outsider.post(refresh, {}).expect(404)
  const state = await maker.state()
  expect(state.collabs[0].payment.status).toBe('open')
  const returnTo =
    '/api/v1/payments/return/' + state.collabs[0].payment.reference + '?razorpay_payment_link_status=paid'
  await request(service.app).get(returnTo).expect(303).expect('Location', '/inbox')
  await maker.client.get(returnTo).expect(303).expect('Location', '/inbox')
  await sponsor.client
    .get(returnTo)
    .expect(303)
    .expect('Location', '/inbox/' + id)
    .expect('Cache-Control', 'no-store')
    .expect('Referrer-Policy', 'no-referrer')
  expect((await sponsor.state()).collabs[0].payment.status).toBe('open')
  expect(await ops('status')).toMatchObject({ paymentReview: 0 })
  const operator = openStore(database, false)
  try {
    operator.run(
      'UPDATE payments SET created_at=? WHERE collab=?',
      new Date(Date.now() - 3_700_000).toISOString(),
      id,
    )
  } finally {
    operator.close()
  }
  expect(await ops('status')).toMatchObject({ paymentReview: 1 })
  expect(JSON.stringify(state)).not.toMatch(/rzp\.io|acc_Test|plink_|trf_|pay_Test/)
  host.settle()
  const final = (await maker.post(refresh, {}).expect(200)).body.data
  expect(final.collabs[0]).toMatchObject({ payment: { status: 'settled' }, cashReceived: false })
  expect(await ops('status')).toMatchObject({ paymentReview: 0 })
  await maker.post(events, { version: 4, action: 'cash-received' }).expect(200)
  expect((await sponsor.state()).collabs[0].cashReceived).toBe(true)
  expect((await outsider.state()).collabs).toEqual([])
  await maker.edit({ published: false }).expect(200)
  expect((await maker.state()).payoutLinked).toBe(false)
  await maker.post('me/close', current).expect(200)
  expect((await sponsor.state()).collabs[0]).toMatchObject({ blocked: true, payment: { status: 'settled' } })
})

it('only an operator can check profile control, material edits invalidate the status and payout binding', async () => {
  const author = await signup('creator')
  const partner = await signup('brand')
  const first = (await author.post('me/check', { url: source }).expect(201)).body.data.check
  expect(first.proof).toBeTruthy()
  expect(JSON.stringify(await partner.state())).not.toContain(first.proof)
  await partner.post('trust/approve', { id: first.id, proof: first.proof }).expect(404)
  const queue = await ops('trust', 'checks')
  expect(JSON.stringify(queue)).not.toContain(first.proof)
  await ops('trust', 'approve', first.id, first.proof)
  expect((await author.state()).me.checked).toBe(true)
  const who = async () => (await partner.state()).profiles.find((p: { id: string }) => p.id === author.id)
  expect((await who()).checked).toBe(true)
  await author.edit({ headline: 'New title' }).expect(200)
  expect((await who()).checked).toBe(true)
  await author.edit({ links: [source, 'https://work.example.test/extras'] }).expect(200)
  expect((await who()).checked).toBe(true)
  await author.edit({ name: 'New public name' }).expect(200)
  expect((await who()).checked).toBeFalsy()
  expect((await author.state()).check.status).toBe('revoked')
  await author.post('me/check', { url: source }).expect(201)
  await author.client
    .delete(route + 'me/check')
    .set(header)
    .expect(200)
  expect((await author.state()).check).toBeUndefined()
})
it('keeps support cases private, includes operator decisions in exports and returns report IDs to authors only', async () => {
  const author = await signup('brand')
  const other = await signup('creator')
  const message = 'Please explain my profile visibility.'
  const answer = 'You can hide your profile using the switch in your profile editor.'
  const submitted = (await author.post('me/support', { topic: 'privacy', message }).expect(201)).body.data
    .cases[0]
  expect(submitted.id).toBeTruthy()
  await ops('trust', 'answer', submitted.id, answer)
  expect((await author.state()).cases[0].answer).toBe(answer)
  expect(JSON.stringify(await other.state())).not.toContain(message)
  const report = (
    await author.post('reports', { profileId: other.id, reason: 'This page is misleading.' }).expect(201)
  ).body.data.reportReference
  expect(report).toMatch(/^r_/)
  expect((await other.state()).reportReference).toBeUndefined()
  expect((await author.state()).reportReference).toBeUndefined()
  const exported = (await author.post('me/export', current).expect(200)).body.data
  expect(exported.cases[0]).toMatchObject({ message, answer })
  expect(exported.consent).toHaveLength(1)
  expect(JSON.stringify(exported)).not.toMatch(/secret|password|proof|emailCode|digest|mail_outbox/i)
  const pending = (await other.post('me/check', { url: source })).body.data.check
  await ops('restrict', report)
  expect((await other.state()).me).toBeNull()
  await expect(ops('trust', 'approve', pending.id, pending.proof)).rejects.toThrow()
  await ops('reinstate', report)
  const resumed = (
    await other.post('auth/login', { email: other.email, password, role: 'creator' }).expect(200)
  ).body.data
  expect(resumed.check.status).toBe('revoked')
})
it('requires a fresh credential for closure and removes personal access including reset requests', async () => {
  const account = await signup('brand')
  const credentials = { email: account.email, role: 'brand' }
  const other = request.agent(service.app)
  await other
    .post(route + 'auth/login')
    .set(header)
    .send({ ...credentials, password })
    .expect(200)
  await account.post('auth/email-code', { ...credentials, purpose: 'reset' }).expect(202)
  await service.flush()
  const before = mail.messages.at(-1)
  await account.post('me/close', { current: 'wrong' }).expect(401)
  expect((await account.state()).me.id).toBe(account.id)
  const closed = (await account.post('me/close', current).expect(200)).body.data
  expect(closed.me).toBeNull()
  expect(closed.profiles).toHaveLength(0)
  expect((await other.get(route + 'state')).body.data.me).toBeNull()
  await service.flush()
  expect(mail.messages.at(-1)?.kind).toBe('closed')
  await account.post('auth/login', { ...credentials, password }).expect(401)
  await account
    .post('auth/reset-email', { ...credentials, code: before!.code, password: secret() })
    .expect(401)
  const db = openStore(database, false)
  try {
    for (const table of [
      'consents',
      'member_security',
      'sessions',
      'recovery',
      'email_challenges',
      'mail_outbox',
    ]) {
      expect(db.all('SELECT * FROM ' + table)).toEqual([])
    }
    expect(JSON.stringify(db.all('SELECT * FROM people'))).not.toContain(account.email)
  } finally {
    db.close()
  }
})
