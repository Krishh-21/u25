import request from 'supertest'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.ts'
import { openStore } from '../server/db/store.ts'
import { snapshot } from '../server/market/snapshot.ts'
import { decide, propose } from '../server/market/negotiation.ts'
import { markRead } from '../server/market/history.ts'
import { publishBrief } from '../server/market/briefs.ts'
import { block } from '../server/market/safety.ts'
import { readNotices, setNoticePrefs } from '../server/market/notices.ts'
import { seed } from '../server/sample/seed.ts'
import type { Notice, Terms } from '../shared/contracts.ts'

const start = Date.parse('2026-12-01T06:00:00.000Z')
const hour = 3_600_000
const tara = 'sample_tara'
const brand = 'sample_goodform'
const terms: Terms = {
  mode: 'paid',
  currency: 'INR',
  fee: 5000,
  perk: '',
  payment: 'Within a week of approval',
  work: 'One short film',
  rights: 'Organic use for 30 days',
  credit: '',
  due: '2026-12-10',
  revisions: 1,
  posting: false,
}
let store: ReturnType<typeof openStore>
const seen = (id: string) => snapshot(store, id, true).notices!
const about = (id: string, collab: string) => seen(id).filter((n: Notice) => n.collabId === collab)
const later = (hours: number) => vi.setSystemTime(Date.now() + hours * hour)

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: start })
  store = openStore(':memory:', true)
  seed(store)
  later(1)
})
afterEach(() => {
  store.close()
  vi.useRealTimers()
})

function offer(title = 'Winter window film') {
  const made = propose(store, brand, {
    recipientId: tara,
    makerId: tara,
    title,
    message: 'Would you film our winter window?',
    terms,
  })
  return made.id
}

it('tells only the other person, newest first, and stops counting once the thread is read', () => {
  const id = offer()
  expect(about(brand, id)).toEqual([])
  expect(about(tara, id)).toMatchObject([
    { kind: 'project', action: 'propose', actorId: brand, read: false, at: new Date().toISOString() },
  ])
  expect(seen(tara)[0].collabId).toBe(id)
  later(1)
  decide(store, tara, id, { action: 'accept', version: 1 })
  expect(about(brand, id)).toMatchObject([{ action: 'accept', actorId: tara, read: false }])
  // Acting on an offer means it has been seen.
  expect(about(tara, id)).toMatchObject([{ action: 'propose', read: true }])
  markRead(store, brand, id, 2)
  expect(about(brand, id)).toMatchObject([{ action: 'accept', read: true }])
  expect(snapshot(store, undefined, true).notices).toBeUndefined()
})

it('folds a run of messages into the latest one', () => {
  const id = offer()
  decide(store, tara, id, { action: 'accept', version: 1 })
  for (const version of [2, 3, 4]) {
    later(1)
    decide(store, brand, id, { action: 'message', version, text: 'Note ' + version })
  }
  expect(about(tara, id).filter((n) => n.action === 'message')).toMatchObject([
    { count: 3, read: false, at: new Date().toISOString() },
  ])
  markRead(store, tara, id, 4)
  expect(about(tara, id).find((n) => n.action === 'message')).toMatchObject({ count: 1, read: false })
})

it('reminds the person whose work is due, two days before, on the day and once late', () => {
  const id = offer()
  decide(store, tara, id, { action: 'accept', version: 1 })
  const reminders = (who: string) => about(who, id).filter((n) => n.kind === 'due')
  expect(reminders(tara)).toEqual([])
  for (const [day, inDays] of [
    ['2026-12-08', 2],
    ['2026-12-10', 0],
    ['2026-12-11', -1],
  ] as const) {
    // Just after midnight in India.
    vi.setSystemTime(Date.parse(day + 'T00:00:00+05:30') + 1000)
    expect(reminders(tara)).toMatchObject([
      { inDays, read: false, at: new Date(day + 'T00:00:00+05:30').toISOString() },
    ])
    readNotices(store, tara, { through: reminders(tara)[0].at })
    expect(reminders(tara)[0].read).toBe(true)
  }
  // The day in between keeps the first reminder, with the days counted down.
  vi.setSystemTime(Date.parse('2026-12-09T12:00:00+05:30'))
  expect(reminders(tara)).toMatchObject([{ inDays: 1, id: id + ':due:2026-12-10:-2', read: true }])
  expect(reminders(brand)).toEqual([])
  decide(store, tara, id, { action: 'submit', version: 2, url: 'https://work.example.test/film' })
  expect(reminders(tara)).toEqual([])
})

it('points creators to new calls in their craft, and respects what they switched off', () => {
  later(24)
  const draft = {
    title: 'Jacket styling day',
    description: 'Style a run of jackets for a small shoot.',
    category: 'Fashion',
    location: 'Mumbai',
    remote: false,
    languages: [],
    image: '',
    deadline: '2026-12-08',
    terms,
  }
  const id = publishBrief(store, brand, draft)
  const calls = (who: string) => seen(who).filter((n) => n.kind === 'call' && n.briefId === id)
  expect(calls(tara)).toMatchObject([{ actorId: brand, read: false }])
  expect(calls(brand)).toEqual([])
  expect(calls('sample_dev')).toEqual([])
  setNoticePrefs(store, tara, { calls: false, reminders: true })
  expect(calls(tara)).toEqual([])
  expect(snapshot(store, tara, true).noticePrefs).toEqual({ calls: false, reminders: true })
  setNoticePrefs(store, tara, { calls: true, reminders: true })
  expect(calls(tara)).toHaveLength(1)
  block(store, tara, brand, true)
  expect(calls(tara)).toEqual([])
})

it('marks everything up to a moment as read, never beyond now and never backwards', () => {
  const first = offer('First film')
  const seenAt = new Date().toISOString()
  later(1)
  const second = offer('Second film')
  readNotices(store, tara, { through: seenAt })
  expect(about(tara, first)[0].read).toBe(true)
  expect(about(tara, second)[0].read).toBe(false)
  readNotices(store, tara, { through: new Date().toISOString() })
  readNotices(store, tara, { through: seenAt })
  expect(about(tara, second)[0].read).toBe(true)
  // Reading a notice is not reading the conversation.
  expect(snapshot(store, tara, true).collabs.find((c) => c.id === second)?.unread).toBe(true)
  expect(() => readNotices(store, tara, { through: '2099-01-01T00:00:00.000Z' })).toThrow()
  expect(() => readNotices(store, tara, { through: 'yesterday' })).toThrow()
})

it('leaves paused contacts out', () => {
  const id = offer()
  block(store, tara, brand, true)
  expect(about(tara, id)).toEqual([])
})

it('needs a signed-in member and keeps each reader separate', async () => {
  vi.useRealTimers()
  const { app, close } = createApp({ database: ':memory:', demo: true, rateLimit: false })
  try {
    const agent = request.agent(app)
    const send = (method: 'post' | 'put', path: string, body: object) =>
      agent[method]('/api/v1' + path)
        .set('X-Featfolk', '1')
        .send(body)
    const through = new Date().toISOString()
    await send('post', '/me/notices/read', { through }).expect(401)
    await send('put', '/me/notices', { calls: false, reminders: false }).expect(401)
    const entered = await send('post', '/auth/demo', { profileId: tara }).expect(200)
    expect(entered.body.data.notices.some((n: Notice) => !n.read)).toBe(true)
    const read = await send('post', '/me/notices/read', { through: new Date().toISOString() }).expect(200)
    expect(read.body.data.notices.every((n: Notice) => n.read)).toBe(true)
    await send('put', '/me/notices', { calls: 'no' }).expect(400)
    const other = await send('post', '/auth/demo', { profileId: brand }).expect(200)
    expect(other.body.data.notices.some((n: Notice) => !n.read)).toBe(true)
  } finally {
    close()
  }
})
