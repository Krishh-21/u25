import request from 'supertest'
import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.ts'
import { instagramClient } from '../server/social/instagram.ts'
import { instagramInbox } from '../server/social/inbox.ts'
import type { Candidate, Grant, LoginClient, SocialServices } from '../server/social/types.ts'
import { mailHarness, secret } from './launch-fixture.ts'

const origin = 'https://site.example.test'
const host = { Host: 'site.example.test', 'X-Forwarded-Proto': 'https' }
const headers = { ...host, Origin: origin, 'X-Featfolk': '1' }
const base = '/api/v1/me/social/'
const webhook = '/api/v1/webhooks/instagram'
const running: ReturnType<typeof createApp>[] = []
const person: Candidate = {
  provider: 'instagram',
  label: '@tiny.studio',
  subject: '1111',
  accountId: '2222',
  audience: 0,
  url: 'https://www.instagram.com/tiny.studio/',
}
const channels: Candidate[] = ['a', 'b'].map((letter) => ({
  provider: 'youtube',
  subject: 'UC' + letter.repeat(22),
  label: 'Channel ' + letter,
  url: 'https://www.youtube.com/channel/UC' + letter.repeat(22),
}))
afterEach(async () => {
  vi.restoreAllMocks()
  for (const app of running.splice(0)) {
    await app.settled()
    app.close()
  }
})

async function setup(enabled = true) {
  const { messages, launch } = mailHarness()
  launch.site.rehearsal = false
  const clientSecret = secret()
  const verifyToken = secret()
  const credential = secret()
  const appSecret = secret()
  const key = randomBytes(32)
  const recipient = '81234'
  const instagram = instagramClient({
    clientId: '88888',
    clientSecret,
    redirectUri: origin + base + 'return/instagram',
  })
  const exchange = vi.fn<LoginClient['exchange']>().mockResolvedValue({ accounts: [person] })
  const dm = instagramInbox({
    accountId: recipient,
    username: 'inbox',
    token: secret(),
    appSecret,
    verifyToken,
  })
  const sender = vi.fn<typeof dm.sender>().mockImplementation(async (subject) => ({
    ...person,
    subject,
    label: subject === '3333' ? person.label : '@other',
    accountId: undefined,
  }))
  const google = vi.fn<LoginClient['exchange']>().mockResolvedValue({ accounts: channels, credential })
  const revoke = vi.fn().mockResolvedValue(undefined)
  const valid = vi.fn().mockResolvedValue(true)
  const figures = vi.fn().mockResolvedValue({ views: 100 })
  const social: SocialServices = enabled
    ? {
        key,
        instagram: { ...instagram, exchange },
        dm: { ...dm, sender },
        youtube: {
          authorize: (state) => 'https://accounts.google.com/o/oauth2/v2/auth?state=' + state,
          exchange: google,
          revoke,
          valid,
          figures,
        },
      }
    : {}
  const service = createApp({ database: ':memory:', origin, launch: { ...launch, social }, rateLimit: false })
  running.push(service)
  const client = request(service.app)
  const email = 'checks@example.test'
  const password = secret()
  const role = 'creator'
  await client
    .post('/api/v1/auth/email-code')
    .set(headers)
    .send({ role, email, purpose: 'signup' })
    .expect(202)
  await service.flush()
  const registered = await client
    .post('/api/v1/auth/register')
    .set(headers)
    .send({
      role,
      email,
      password,
      name: 'Test studio',
      adult: true,
      emailCode: messages[0].code,
      policyVersion: launch.site.policyVersion,
    })
    .expect(201)
  const cookie = registered.get('set-cookie')![0].split(';')[0]
  const post = (route: string, data: object = {}) =>
    client
      .post(base + route)
      .set(headers)
      .set('Cookie', cookie)
      .send(data)
  const state = () => client.get('/api/v1/state').set(host).set('Cookie', cookie)
  const start = async (provider = 'instagram') => {
    const response = await post('login', { provider }).expect(200)
    const url = new URL(response.body.data.url)
    expect(url.protocol).toBe('https:')
    expect(url.searchParams.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/)
    return url.searchParams.get('state')!
  }
  const callback = (provider: string, query: object, session = cookie) =>
    client
      .get(base + 'return/' + provider)
      .set(host)
      .set('Cookie', session)
      .query(query)
  const notify = (
    body: string,
    sig = 'sha256=' + createHmac('sha256', appSecret).update(body).digest('hex'),
  ) => client.post(webhook).set(host).set('X-Hub-Signature-256', sig).type('json').send(body)
  function message(text: string, id = '3333', timestamp = Date.now()) {
    return JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: recipient,
          messaging: [
            { sender: { id }, recipient: { id: recipient }, timestamp, message: { mid: secret(), text } },
          ],
        },
      ],
    })
  }
  const signed = (issued_at = Math.floor(Date.now() / 1000)) => {
    const data = Buffer.from(
      JSON.stringify({ issued_at, user_id: person.subject, algorithm: 'HMAC-SHA256' }),
    ).toString('base64url')
    return createHmac('sha256', clientSecret).update(data).digest('base64url') + '.' + data
  }
  return {
    service,
    client,
    cookie,
    post,
    callback,
    start,
    state,
    notify,
    message,
    verifyToken,
    sender,
    exchange,
    google,
    revoke,
    valid,
    credential,
    password,
    signed,
  }
}

it('does not permit synthetic proof on a protected site with or without services', async () => {
  const { state, post, client } = await setup(false)
  expect((await state()).body.data.social).toEqual({ practice: false, instagram: false, youtube: false })
  await post('dm', { username: 'studio' }).expect(503)
  await post('login', { provider: 'instagram' }).expect(503)
  await post('login', { provider: 'youtube' }).expect(503)
  await post('practice', { id: 'arbitrary' }).expect(403)
  await client.get(webhook).set(host).expect(404)
})

it('binds the OAuth callback to the method and cookie, consumes state once and asks for a private confirmation', async () => {
  const { start, callback, post, state, exchange, client, cookie, password } = await setup()
  const nonce = await start()
  const code = secret()
  const query = { code, state: nonce }
  for (const response of [
    await callback('instagram', query, '__Host-featfolk=' + secret()),
    await callback('instagram', { ...query, state: secret() }),
    await callback('youtube', query),
  ])
    expect(response.headers.location).toBe('/connect?result=expired')
  expect(exchange).not.toHaveBeenCalled()
  const response = await callback('instagram', query).expect(303)
  expect(response.headers.location).toBe('/connect?result=review')
  expect(response.headers['cache-control']).toContain('no-store')
  expect(response.text).not.toContain(code)
  expect((await callback('instagram', query)).headers.location).toBe('/connect?result=expired')
  expect(exchange).toHaveBeenCalledTimes(1)
  expect(exchange).toHaveBeenCalledWith(code, expect.stringMatching(/^[A-Za-z0-9_-]{43}$/))
  const review = (await post('pending')).body.data
  expect(review.choices).toEqual([
    { provider: 'instagram', label: person.label, url: person.url, audience: 0 },
  ])
  expect((await state()).body.data.connections).toEqual([])
  const snapshot = (await post('connect', { id: review.id, choice: 0, visible: true }).expect(200)).body.data
  expect(snapshot.connections).toMatchObject([{ practice: false, visible: true, label: person.label }])
  expect(snapshot.me.published).toBe(false)
  expect(snapshot.me.socials).toBeUndefined()
  expect(snapshot.me.checked).toBeUndefined()
  const exported = await client
    .post('/api/v1/me/export')
    .set(headers)
    .set('Cookie', cookie)
    .send({ current: password })
    .expect(200)
  expect(exported.body.data.connections).toEqual(snapshot.connections)
  for (const key of ['subject', 'accountId', 'credential', 'verifier'])
    expect(exported.text).not.toContain('"' + key + '"')
})

it('handles denial, provider failure, no channel and state replacement without an accidental link', async () => {
  const { start, callback, post, state, exchange, google, credential, revoke } = await setup()
  const first = await start()
  const second = await start()
  expect((await callback('instagram', { state: first, code: secret() })).headers.location).toBe(
    '/connect?result=expired',
  )
  expect((await callback('instagram', { state: second, error: 'access_denied' })).headers.location).toBe(
    '/connect?result=cancelled',
  )
  exchange.mockRejectedValueOnce(new Error('private provider error'))
  expect((await callback('instagram', { state: await start(), code: secret() })).headers.location).toBe(
    '/connect?result=unavailable',
  )
  google.mockResolvedValueOnce({ accounts: [], credential })
  expect(
    (await callback('youtube', { state: await start('youtube'), code: secret() })).headers.location,
  ).toBe('/connect?result=empty')
  expect(revoke).toHaveBeenCalledWith(credential)
  expect((await post('pending')).body.data).toBeNull()
  expect((await state()).body.data.connections).toEqual([])
})

it('drops an exchange that returns after the member replaces the check and retires the unused grant', async () => {
  const { start, callback, post, google, credential, revoke } = await setup()
  const gate = Promise.withResolvers<Grant>()
  const arrived = Promise.withResolvers<void>()
  google.mockImplementationOnce(() => {
    arrived.resolve()
    return gate.promise
  })
  const result = callback('youtube', { state: await start('youtube'), code: secret() }).then(
    (r) => r.headers.location,
  )
  await arrived.promise
  const dm = (await post('dm', { username: 'studio' })).body.data
  gate.resolve({ accounts: channels, credential })
  expect(await result).toBe('/connect?result=expired')
  expect((await post('pending')).body.data).toEqual(dm)
  expect(revoke).toHaveBeenCalledWith(credential)
})

it('confirms the selected channel only, never leaks the refresh token and revokes on closure', async () => {
  const { start, callback, post, state, client, cookie, password, revoke, credential } = await setup()
  const nonce = await start('youtube')
  await callback('youtube', { state: nonce, code: secret() }).expect(303)
  const review = await post('pending')
  expect(review.text).not.toContain(credential)
  expect(review.body.data.choices).toHaveLength(2)
  const response = await post('connect', { id: review.body.data.id, choice: 1, visible: false }).expect(200)
  expect(response.body.data.connections[0]).toMatchObject({
    label: channels[1].label,
    visible: false,
    method: 'youtube',
  })
  expect((await state()).text).not.toContain(credential)
  expect(response.text).not.toContain(channels[0].label)
  expect(revoke).not.toHaveBeenCalled()
  await client
    .post('/api/v1/me/close')
    .set(headers)
    .set('Cookie', cookie)
    .send({ current: password })
    .expect(200)
  expect(revoke).toHaveBeenCalledWith(credential)
})

it('verifies the Instagram webhook bytes and sender, ignoring unrelated, stale and replayed messages', async () => {
  const { post, client, verifyToken, sender, notify, message, state } = await setup()
  const handshake = { 'hub.mode': 'subscribe', 'hub.verify_token': verifyToken, 'hub.challenge': '4281' }
  await client.get(webhook).set(host).query(handshake).expect(200, '4281')
  await client
    .get(webhook)
    .set(host)
    .query({ ...handshake, 'hub.verify_token': 'wrong' })
    .expect(403)
  const dm = (await post('dm', { username: person.label })).body.data
  const { id, code } = dm
  expect(code).toMatch(/^FF-[0-9A-F]{16}$/)
  await post('practice', { id }).expect(403)
  await notify(message(code), 'sha256=invalid').expect(403)
  await notify(message('hi')).expect(200)
  await notify(message(code, '3333', Date.now() - 120000)).expect(200)
  await post('verify', { id }).expect(409)
  expect(sender).not.toHaveBeenCalled()
  await notify(message(code, '4444')).expect(200)
  await post('verify', { id }).expect(409)
  expect(sender).toHaveBeenCalledWith('4444')
  const payload = message(code)
  await notify(payload).expect(200)
  await notify(payload).expect(200)
  sender.mockRejectedValueOnce(new Error('private error'))
  expect((await post('verify', { id }).expect(503)).text).not.toContain('private error')
  const proof = await post('verify', { id }).expect(200)
  expect(proof.body.data.choices[0].label).toBe(person.label)
  expect(proof.text).not.toContain(code)
  await post('connect', { id: proof.body.data.id, choice: 0, visible: false }).expect(200)
  const link = (await state()).body.data.connections[0]
  expect(link).toMatchObject({ label: person.label, method: 'dm', practice: false })
  await post('disconnect', { id: link.id }).expect(200)
  await notify(payload).expect(200)
  const next = (await post('dm', { username: person.label })).body.data
  await post('verify', { id: next.id }).expect(409)
})

it('processes signed Meta deletion and deauthorization even without an app cookie and prevents callback replay', async () => {
  const { start, post, callback, client, state, signed } = await setup()
  const confirm = async () => {
    await callback('instagram', { state: await start(), code: secret() }).expect(303)
    const { id } = (await post('pending')).body.data
    await post('connect', { id, choice: 0, visible: false }).expect(200)
  }
  const submit = (event: string, payload: string) =>
    client
      .post(webhook + '/' + event)
      .set(host)
      .type('form')
      .send({ signed_request: payload })
  await confirm()
  await submit('deletion', 'bad').expect(403)
  expect((await state()).body.data.connections).toHaveLength(1)
  const issued = Math.floor(Date.now() / 1000)
  const ticket = signed(issued)
  const result = await submit('deletion', ticket).expect(200)
  const { url, confirmation_code } = result.body
  expect(confirmation_code).toMatch(/^[a-zA-Z0-9]+$/)
  expect(url).toBe(origin + webhook + '/status/' + confirmation_code)
  await client
    .get(new URL(url).pathname)
    .set(host)
    .expect(200, /removed/i)
  expect((await state()).body.data.connections).toEqual([])
  const clock = vi.spyOn(Date, 'now').mockReturnValue((issued + 3) * 1000)
  await confirm()
  await submit('deletion', ticket).expect(200)
  expect((await state()).body.data.connections).toHaveLength(1)
  clock.mockReturnValue((issued + 4) * 1000)
  await submit('deauthorize', signed()).expect(200)
  expect((await state()).body.data.connections).toEqual([])
})

it('matches the newest DM when an earlier sender cannot be resolved, including after a burst of other senders', async () => {
  const { post, sender, message, notify } = await setup()
  const { id, code } = (await post('dm', { username: person.label })).body.data
  for (const value of ['1118', '1119', '1120', '1121', '3333']) await notify(message(code, value)).expect(200)
  sender.mockImplementation(async (subject) => {
    if (subject !== '3333') throw new Error('account unavailable')
    return { ...person, subject }
  })
  const verified = await post('verify', { id }).expect(200)
  expect(verified.body.data.choices[0].label).toBe(person.label)
  expect(sender.mock.calls.length).toBeLessThanOrEqual(4)
  sender.mockResolvedValue({ ...person, subject: '3333', label: '@renamed' })
  await post('connect', { id: verified.body.data.id, choice: 0, visible: true }).expect(410)
  expect((await post('pending')).body.data).toBeNull()
})

it('rejects channel loss at confirmation, preserves retry on temporary errors and respects cancellation mid-confirmation', async () => {
  const { start, callback, post, state, revoke, valid, credential } = await setup()
  async function prepare() {
    await callback('youtube', { state: await start('youtube'), code: secret() }).expect(303)
    return (await post('pending')).body.data.id
  }
  const id = await prepare()
  const confirm = (id: string) => post('connect', { id, choice: 1, visible: true })
  valid.mockRejectedValueOnce(new Error('temporary'))
  await confirm(id).expect(503)
  expect((await post('pending')).body.data.id).toBe(id)
  valid.mockResolvedValueOnce(false)
  await confirm(id).expect(410)
  expect(valid).toHaveBeenCalledWith(credential, channels[1].subject)
  expect(revoke).toHaveBeenCalledWith(credential)
  const another = await prepare()
  const check = Promise.withResolvers<boolean>()
  const arrived = Promise.withResolvers<void>()
  valid.mockImplementationOnce(() => {
    arrived.resolve()
    return check.promise
  })
  const result = confirm(another).then((r) => r.status)
  await arrived.promise
  await post('cancel', { id: another }).expect(200)
  check.resolve(true)
  expect(await result).toBe(410)
  expect((await state()).body.data.connections).toEqual([])
})

it('honours a delayed signed withdrawal issued during the provider lookup', async () => {
  const { start, callback, post, state, client, signed, exchange } = await setup()
  const time = Math.floor(Date.now() / 1000)
  const clock = vi.spyOn(Date, 'now').mockReturnValue(time * 1000)
  const nonce = await start()
  exchange.mockImplementationOnce(async () => {
    clock.mockReturnValue((time + 5) * 1000)
    return { accounts: [person] }
  })
  await callback('instagram', { state: nonce, code: secret() })
  const { id } = (await post('pending')).body.data
  await post('connect', { id, choice: 0, visible: true }).expect(200)
  await client
    .post(webhook + '/deletion')
    .set(host)
    .type('form')
    .send({ signed_request: signed(time + 2) })
    .expect(200)
  expect((await state()).body.data.connections).toEqual([])
})

it('marks a real DM received on return only after matching the signed sender against Instagram', async () => {
  const { post, notify, message, sender } = await setup()
  const { id, code } = (await post('dm', { username: person.label })).body.data
  await notify(message(code, '4444')).expect(200)
  expect((await post('pending')).body.data.received).toBe(false)
  await notify(message(code)).expect(200)
  expect((await post('pending')).body.data).toMatchObject({ id, received: true })
  const calls = sender.mock.calls.length
  await post('pending').expect(200)
  await post('verify', { id }).expect(200)
  expect(sender).toHaveBeenCalledTimes(calls)
})

it('allows a member to start Google over during channel selection without conflicting with the abandoned permission', async () => {
  const { callback, start, post, credential, revoke } = await setup()
  for (let i = 0; i < 2; i++) {
    const response = await callback('youtube', { state: await start('youtube'), code: secret() })
    expect(response.headers.location).toBe('/connect?result=review')
  }
  expect(revoke).toHaveBeenCalledWith(credential)
  const id = (await post('pending')).body.data.id
  await post('cancel', { id }).expect(200)
  expect(revoke).toHaveBeenCalledTimes(2)
})

it('rechecks hidden DM and Google connections before sharing them again and still allows private removal', async () => {
  const { callback, start, post, state, notify, message, sender, valid, revoke } = await setup()
  const connect = async () => {
    const { id } = (await post('pending')).body.data
    const profile = (await post('connect', { id, choice: 0, visible: false }).expect(200)).body.data
    return profile.connections.at(-1).id
  }
  await callback('youtube', { state: await start('youtube'), code: secret() })
  const channel = await connect()
  const { id, code } = (await post('dm', { username: person.label })).body.data
  await notify(message(code)).expect(200)
  await post('verify', { id }).expect(200)
  const inbox = await connect()
  valid.mockRejectedValueOnce(new Error('offline'))
  await post('visibility', { id: channel, visible: true }).expect(503)
  expect((await state()).body.data.connections[0].visible).toBe(false)
  valid.mockResolvedValueOnce(false)
  await post('visibility', { id: channel, visible: true }).expect(410)
  expect(revoke).toHaveBeenCalledTimes(1)
  sender.mockResolvedValue({ ...person, subject: '3333', label: '@different' })
  await post('visibility', { id: inbox, visible: true }).expect(410)
  expect((await state()).body.data.connections).toEqual([])
})

it('lets a later hide decision supersede a pending visibility check', async () => {
  const { callback, start, post, state, valid } = await setup()
  await callback('youtube', { state: await start('youtube'), code: secret() })
  const review = (await post('pending')).body.data
  const connection = (await post('connect', { id: review.id, choice: 0, visible: false })).body.data
    .connections[0]
  const gate = Promise.withResolvers<boolean>()
  const arrived = Promise.withResolvers<void>()
  valid.mockImplementationOnce(() => {
    arrived.resolve()
    return gate.promise
  })
  const show = post('visibility', { id: connection.id, visible: true }).then((r) => r.status)
  await Promise.race([arrived.promise, show])
  await post('visibility', { id: connection.id, visible: false }).expect(200)
  gate.resolve(true)
  expect(await show).toBe(409)
  expect((await state()).body.data.connections[0].visible).toBe(false)
})
