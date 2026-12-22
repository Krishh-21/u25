import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { openStore } from '../server/db/store.ts'
import type { Store } from '../server/db/store.ts'
import {
  requestCode,
  redeem,
  enqueueNotice,
  flushMail,
  mailStats,
  resend,
  expireMail,
} from '../server/people/mail.ts'
import type { Mailer, Delivery } from '../server/people/mail.ts'
import { blankProfile, createPerson } from '../server/people/profiles.ts'

let store: Store
let mails: Delivery[]
let service: Mailer
const input = { email: 'pilot@example.test', role: 'creator' as const, purpose: 'signup' as const }
const submit = (code: string) => redeem(store, service, { ...input, code }, () => true)
const tick = (seconds: number) => vi.advanceTimersByTime(seconds * 1000)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  store = openStore(':memory:', false)
  mails = []
  service = {
    key: randomBytes(32),
    send: async (mail) => {
      mails.push(mail)
    },
  }
})
afterEach(() => {
  store.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('binds short-lived proofs to address, role and purpose, and consumes exactly once', async () => {
  expect(requestCode(store, service, { ...input, email: ' PILOT@EXAMPLE.test ' })).toEqual({
    requested: true,
  })
  expect(requestCode(store, service, input)).toEqual({ requested: true })
  expect(mails).toHaveLength(0)
  await flushMail(store, service)
  expect(mails).toHaveLength(1)
  const { code } = mails[0]
  expect(code).toMatch(/^\d{8}$/)
  for (const table of ['email_challenges', 'mail_outbox', 'auth_limits']) {
    expect(JSON.stringify(store.all('SELECT * FROM ' + table))).not.toContain(code)
  }
  for (const wrong of [
    { email: 'other@example.test' },
    { role: 'brand' as const },
    { purpose: 'reset' as const },
  ]) {
    expect(() => redeem(store, service, { ...input, ...wrong, code: code! }, () => true)).toThrow(/code/i)
  }
  expect(() => submit(code! + '1')).toThrow()
  expect(() =>
    redeem(store, service, { ...input, code: code! }, () => {
      throw Error('rollback')
    }),
  ).toThrow('rollback')
  expect(submit(code!)).toBe(true)
  expect(() => submit(code!)).toThrow(/code/i)
  expect(mailStats(store)).toEqual({ queued: 0, failed: 0 })
})
it('limits requests per address, drops stale sends, expires and locks after five errors', async () => {
  for (let i = 0; i < 8; i++) {
    requestCode(store, service, input)
    tick(61)
  }
  await flushMail(store, service)
  expect(mails).toHaveLength(1)
  const { code } = mails[0]
  for (let i = 0; i < 5; i++)
    expect(() => submit(code === '00000000' ? '11111111' : '00000000')).toThrow(/code/i)
  expect(() => submit(code!)).toThrow(/code/i)
  requestCode(store, service, input)
  await flushMail(store, service)
  expect(mails).toHaveLength(1)
  tick(3601)
  requestCode(store, service, input)
  await flushMail(store, service)
  expect(mails).toHaveLength(2)
  tick(601)
  expect(() => submit(mails[1].code!)).toThrow(/code/i)
  tick(86400)
  expireMail(store)
  expect(store.all('SELECT * FROM email_challenges')).toHaveLength(0)
  expect(store.all('SELECT * FROM auth_limits')).toHaveLength(0)
})
it('does not expose membership or send to a mismatch, and binds reset to a real role', async () => {
  const reset = { ...input, purpose: 'reset' as const }
  expect(requestCode(store, service, { ...reset, email: 'unknown@example.test' })).toEqual({
    requested: true,
  })
  const id = createPerson(store, 'creator', blankProfile('Pilot'), { email: input.email, password: 'unused' })
  store.run('INSERT INTO member_security VALUES(?,?)', id, new Date().toISOString())
  expect(requestCode(store, service, input)).toEqual({ requested: true })
  expect(requestCode(store, service, { ...reset, role: 'brand' })).toEqual({ requested: true })
  await flushMail(store, service)
  expect(mails).toEqual([])
  tick(61)
  requestCode(store, service, reset)
  await flushMail(store, service)
  expect(redeem(store, service, { ...reset, code: mails[0].code! }, (person) => person)).toBe(id)
  expect(() => requestCode(store, service, { ...input, email: 'a@b\nX' })).toThrow()
})
it('uses an atomic lease and bounded retries, never logging the rejected address or error', async () => {
  requestCode(store, service, input)
  const fail = vi.fn(async () => {
    throw Error('provider error')
  })
  service.send = fail
  await Promise.all([flushMail(store, service), flushMail(store, service)])
  expect(fail).toHaveBeenCalledTimes(1)
  tick(30)
  await flushMail(store, service)
  expect(fail).toHaveBeenCalledTimes(2)
  expect(fail.mock.calls[0]).toEqual(fail.mock.calls[1])
  for (let i = 0; i < 6; i++) {
    tick(80)
    await flushMail(store, service)
  }
  expect(mailStats(store)).toEqual({ queued: 0, failed: 1 })
  tick(86401)
  expireMail(store)
  expect(mailStats(store)).toEqual({ queued: 0, failed: 0 })
})
it('delivers only to a fixed endpoint with idempotency and no links or sensitive metadata', async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: 'sent' }))
    .mockResolvedValueOnce(new Response('', { status: 400 }))
  vi.stubGlobal('fetch', send)
  service.send = resend({
    apiKey: 'private',
    from: 'from@example.test',
    operator: 'Test site',
    supportEmail: 'help@example.test',
  })
  requestCode(store, service, input)
  await flushMail(store, service)
  const [url, options] = send.mock.calls[0]
  expect(url).toBe('https://api.resend.com/emails')
  expect(options.redirect).toBe('error')
  expect(options.headers['Idempotency-Key']).toBeTruthy()
  expect(JSON.parse(options.body)).toMatchObject({ to: [input.email], from: 'from@example.test' })
  expect(options.body).toMatch(/\d{8}/)
  expect(options.body).not.toMatch(/https?:|private/)
  enqueueNotice(store, input.email, 'password')
  await flushMail(store, service)
  expect(JSON.parse(send.mock.calls[1][1].body).text).toContain('help@example.test')
  expect(mailStats(store)).toEqual({ queued: 0, failed: 1 })
})
