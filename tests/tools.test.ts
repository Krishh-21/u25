import request from 'supertest'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.ts'
import { openStore } from '../server/db/store.ts'
import { createCampaign, deleteCampaign, updateCampaign } from '../server/market/campaigns.ts'
import { addNote, settleNote, shareDraft } from '../server/market/drafts.ts'
import { decide, propose } from '../server/market/negotiation.ts'
import { addResult, forgetFigures, removeResult, saveFigures, videoFor } from '../server/market/results.ts'
import { block } from '../server/market/safety.ts'
import { snapshot } from '../server/market/snapshot.ts'
import { sendAlert, setAlerts } from '../server/people/alerts.ts'
import { resend } from '../server/people/mail.ts'
import type { Delivery } from '../server/people/mail.ts'
import { seed } from '../server/sample/seed.ts'
import { attach } from '../server/social/links.ts'
import type { Decision, Terms } from '../shared/contracts.ts'

const day = 86_400_000
const tara = 'sample_tara'
const kabir = 'sample_kabir'
const brand = 'sample_goodform'
const cafe = 'sample_slowday'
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
  posting: true,
}
let store: ReturnType<typeof openStore>
const pass = (days: number) => vi.setSystemTime(Date.now() + days * day)
const see = (who?: string) => snapshot(store, who, true)
const project = (who: string, id: string) => see(who).collabs.find((c) => c.id === id)!
const signalsOf = (who: string) => see().profiles.find((p) => p.id === who)?.signals

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-01T06:00:00.000Z') })
  store = openStore(':memory:', true)
  seed(store)
})
afterEach(() => {
  store.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const act = (who: string, id: string, decision: Omit<Decision, 'version'>) =>
  decide(store, who, id, { ...decision, version: project(who, id).version })
let titles = 0
function offer(from = brand, over: Partial<Terms> = {}) {
  return propose(store, from, {
    recipientId: tara,
    makerId: tara,
    title: 'Window film ' + ++titles,
    message: 'Would you film our window?',
    terms: { ...terms, due: new Date(Date.now() + 9 * day).toISOString().slice(0, 10), ...over },
  }).id
}
function working(from = brand) {
  const id = offer(from)
  act(tara, id, { action: 'accept' })
  return id
}
const share = (id: string) => act(tara, id, { action: 'submit', url: 'https://example.org/film' })
function finished(from = brand) {
  const id = working(from)
  share(id)
  act(from, id, { action: 'complete' })
  return id
}

describe('reviews that open together', () => {
  const review = (text: string) => ({ action: 'review', stars: 4, text }) as const
  it('says a review is waiting without saying what is in it, until both are in', () => {
    const id = finished()
    act(brand, id, review('Late but lovely'))
    expect(project(brand, id).history.at(-1)).toMatchObject({ text: 'Late but lovely', stars: 4 })
    const waiting = project(tara, id).history.at(-1)!
    expect(waiting).toEqual({ action: 'review', actorId: brand, at: waiting.at, sealed: true })
    expect(JSON.stringify([see(tara), see()])).not.toContain('Late but lovely')
    act(tara, id, review('Kind and clear'))
    expect(project(tara, id).history.filter((h) => h.action === 'review')).toMatchObject([
      { text: 'Late but lovely' },
      { text: 'Kind and clear' },
    ])
    expect(see().reviews).toHaveLength(2)
  })
  it('opens a lone review after two weeks and then takes no answer to it', () => {
    const id = finished()
    act(brand, id, review('Would book again'))
    pass(13)
    expect(see().reviews).toEqual([])
    pass(1)
    expect(see().reviews).toMatchObject([{ text: 'Would book again', profileId: tara }])
    expect(() => act(tara, id, review('Well, now that I have read that'))).toThrow(/closed/)
  })
})

describe('signals', () => {
  it('appear once a habit holds with more than one person', () => {
    for (const from of [brand, brand, cafe]) {
      const id = finished(from)
      expect(signalsOf(from) ?? []).not.toContain('pays')
      act(tara, id, { action: 'cash-received' })
    }
    expect(signalsOf(tara)).toEqual(['replies', 'on-time', 'again'])
    expect(signalsOf(brand)).toEqual(['again'])
  })
  it('stay silent about anything less than good', () => {
    for (const from of [brand, brand, cafe]) offer(from)
    pass(3)
    expect(signalsOf(tara)).toBeUndefined()
    const text = JSON.stringify(see().profiles)
    for (const word of ['replies', 'kept', 'total', 'late', 'missed']) expect(text).not.toContain('"' + word)
  })
  it('credits a payer whose fee is confirmed soon after approval, across different creators', () => {
    const pay = (maker: string) => {
      const { id } = propose(store, brand, {
        recipientId: maker,
        makerId: maker,
        title: 'Poster ' + maker + titles++,
        message: 'Would you make this?',
        terms,
      })
      act(maker, id, { action: 'accept' })
      act(maker, id, { action: 'submit', url: 'https://example.org/work' })
      act(brand, id, { action: 'complete' })
      act(maker, id, { action: 'cash-received' })
    }
    for (const maker of [tara, tara, kabir]) pay(maker)
    expect(signalsOf(brand)).toContain('pays')
  })
})

describe('campaigns', () => {
  const empty = { name: 'Monsoon drop', currency: 'INR', budget: 50000, briefIds: [], collabIds: [] }
  it('groups a brand’s own briefs and projects, and counts each only once', () => {
    const id = offer()
    const brief = see(brand).briefs.find((b) => b.ownerId === brand)!.id
    const first = createCampaign(store, brand, { ...empty, briefIds: [brief, brief], collabIds: [id] })
    expect(see(brand).campaigns).toMatchObject([
      { id: first, budget: 50000, briefIds: [brief], collabIds: [id] },
    ])
    const second = createCampaign(store, brand, { ...empty, name: 'Winter', collabIds: [id] })
    expect(see(brand).campaigns!.find((c) => c.id === first)!.collabIds).toEqual([])
    updateCampaign(store, brand, second, { ...empty, name: 'Winter film', budget: 0.5 })
    expect(see(brand).campaigns!.find((c) => c.id === second)).toMatchObject({
      name: 'Winter film',
      budget: 0.5,
      collabIds: [],
    })
    deleteCampaign(store, brand, first)
    expect(see(brand).campaigns).toHaveLength(1)
    expect(see(brand).briefs.some((b) => b.id === brief)).toBe(true)
    expect(see(tara).campaigns).toBeUndefined()
    expect(see(cafe).campaigns).toEqual([])
  })
  it('refuses creators, other people’s records and work the brand is not paying for', () => {
    const id = offer()
    const theirs = see(cafe).briefs.find((b) => b.ownerId === cafe)!.id
    expect(() => createCampaign(store, tara, empty)).toThrow(/brand accounts/)
    expect(() => createCampaign(store, cafe, { ...empty, collabIds: [id] })).toThrow(/unavailable/)
    expect(() => createCampaign(store, brand, { ...empty, briefIds: [theirs] })).toThrow(/unavailable/)
    const campaign = createCampaign(store, brand, empty)
    expect(() => updateCampaign(store, cafe, campaign, empty)).toThrow(/unavailable/)
    expect(() => deleteCampaign(store, cafe, campaign)).toThrow(/unavailable/)
    expect(() => createCampaign(store, brand, { ...empty, budget: -1 })).toThrow()
  })
})

describe('draft feedback', () => {
  const still = { title: 'First cut', image: '/media/skate.webp', url: '' }
  const clip = { title: 'Rough edit', image: '', url: 'https://youtu.be/abcdefghijk' }
  it('pins notes to a spot or a moment, for the two people on the project only', () => {
    const id = working()
    const image = shareDraft(store, tara, id, still)
    const video = shareDraft(store, tara, id, clip)
    const note = addNote(store, brand, image, { text: 'Lose this lamp', x: 40.5, y: 12 })
    addNote(store, brand, video, { text: 'Cut sooner', seconds: 14 })
    addNote(store, tara, video, { text: 'Will do' })
    settleNote(store, tara, note, { done: true })
    expect(project(brand, id).drafts).toMatchObject([
      { title: 'First cut', notes: [{ authorId: brand, x: 40.5, y: 12, done: true }] },
      { title: 'Rough edit', notes: [{ seconds: 14, done: false }, { text: 'Will do' }] },
    ])
    expect(see(tara).notices).toContainEqual(
      expect.objectContaining({ kind: 'feedback', collabId: id, count: 1, read: false }),
    )
    expect(see(brand).notices!.filter((n) => n.kind === 'draft')).toHaveLength(2)
    expect(JSON.stringify([see(kabir), see()])).not.toContain('Lose this lamp')
    expect(() => addNote(store, kabir, image, { text: 'Hello' })).toThrow(/unavailable/)
    expect(() => settleNote(store, kabir, note, { done: false })).toThrow(/unavailable/)
  })
  it('takes drafts only from the maker, and only while there is work to do', () => {
    const id = offer()
    expect(() => shareDraft(store, tara, id, still)).toThrow(/close/)
    act(tara, id, { action: 'accept' })
    expect(() => shareDraft(store, brand, id, still)).toThrow(/making the work/)
    for (const bad of [
      { ...still, url: clip.url },
      { ...still, image: '' },
      { ...clip, url: 'http://example.org/a' },
      { ...still, image: '/api/v1/media/img_123' },
    ])
      expect(() => shareDraft(store, tara, id, bad)).toThrow()
    const draft = shareDraft(store, tara, id, still)
    for (const bad of [
      { text: 'x', x: 5 },
      { text: 'x', x: 5, y: 101 },
      { text: 'x', seconds: 4 },
      { text: ' ' },
    ])
      expect(() => addNote(store, brand, draft, bad)).toThrow()
    expect(() =>
      addNote(store, brand, shareDraft(store, tara, id, clip), { text: 'x', x: 1, y: 1 }),
    ).toThrow()
    share(id)
    addNote(store, brand, draft, { text: 'Still fine to talk' })
    act(brand, id, { action: 'complete' })
    expect(() => addNote(store, brand, draft, { text: 'Too late' })).toThrow(/close/)
    expect(project(brand, id).drafts).toHaveLength(2)
  })
  it('stops when either person blocks the other', () => {
    const id = working()
    const draft = shareDraft(store, tara, id, still)
    block(store, tara, brand, true)
    expect(() => addNote(store, brand, draft, { text: 'Hello?' })).toThrow(/blocked/)
  })
})

describe('results', () => {
  const post = { url: 'https://www.youtube.com/watch?v=abcdefghijk', views: 900, likes: 40 }
  it('are typed in by the maker, once there is work to show', () => {
    const id = working()
    expect(() => addResult(store, tara, id, post)).toThrow(/once the work/)
    share(id)
    expect(() => addResult(store, brand, id, post)).toThrow(/Only the person who posted/)
    addResult(store, tara, id, post)
    addResult(store, tara, id, { ...post, views: 1500 })
    expect(project(brand, id).results).toMatchObject([{ views: 1500, likes: 40, checked: false }])
    expect(see(brand).notices!.filter((n) => n.kind === 'result')).toHaveLength(1)
    const [{ id: result }] = project(tara, id).results!
    expect(() => removeResult(store, brand, result)).toThrow()
    removeResult(store, tara, result)
    expect(project(brand, id).results).toBeUndefined()
    for (const bad of [
      { ...post, views: -1 },
      { ...post, views: 1.5 },
      { ...post, url: 'http://a.example' },
    ])
      expect(() => addResult(store, tara, id, bad)).toThrow()
  })
  it('recognises YouTube links and nothing that only looks like one', () => {
    const id = finished()
    const video = (url: string) => {
      addResult(store, tara, id, { url, views: 1 })
      const row = project(tara, id).results!.find((r) => r.url === url)!
      try {
        return videoFor(store, tara, row.id)
      } finally {
        removeResult(store, tara, row.id)
      }
    }
    for (const url of [
      post.url,
      'https://youtu.be/abcdefghijk?t=4',
      'https://m.youtube.com/shorts/abcdefghijk',
    ])
      expect(video(url)).toBe('abcdefghijk')
    for (const url of [
      'https://youtube.com.example.org/watch?v=abcdefghijk',
      'https://youtube.com/watch?v=short',
    ])
      expect(() => video(url)).toThrow(/Only YouTube/)
  })
  it('lets checked figures go when the channel is disconnected or four weeks pass', () => {
    const id = finished()
    addResult(store, tara, id, post)
    const [{ id: result }] = project(tara, id).results!
    const connect = () => {
      store.run("INSERT INTO social_grants VALUES('g','sealed',?,?)", Date.now(), Date.now() + day)
      const channel = {
        provider: 'youtube',
        subject: 'UCx',
        label: 'Tara',
        url: 'https://youtube.com/c',
      } as const
      attach(store, tara, 'youtube', channel, true, false, Date.now(), 'g')
    }
    const check = () => {
      saveFigures(store, tara, result, { views: 7000 })
      forgetFigures(store)
      return project(brand, id).results![0]
    }
    expect(check()).not.toHaveProperty('views')
    connect()
    expect(check()).toMatchObject({ views: 7000, checked: true })
    pass(28)
    forgetFigures(store)
    expect(project(brand, id).results![0]).toMatchObject({ checked: false })
    expect(project(brand, id).results![0]).not.toHaveProperty('views')
  })
})

it('serves a draft image to the project partner and nobody else', async () => {
  vi.useRealTimers()
  const app = createApp({ database: ':memory:', demo: true, rateLimit: false })
  const enter = async (profileId: string) => {
    const agent = request.agent(app.app)
    await agent.post('/api/v1/auth/demo').set('X-Featfolk', '1').send({ profileId }).expect(200)
    return agent
  }
  try {
    const maker = await enter(tara)
    const partner = await enter(brand)
    const stranger = await enter(kabir)
    const state = (await maker.get('/api/v1/state')).body.data
    const open = state.collabs.find((c: { title: string }) => c.title === 'A rooftop lookbook')
    const send = (agent: typeof maker, method: 'post' | 'put' | 'delete', route: string, body: object = {}) =>
      agent[method]('/api/v1/' + route)
        .set('X-Featfolk', '1')
        .send(body)
    await send(maker, 'post', `collabs/${open.id}/events`, { action: 'accept', version: 1 }).expect(200)
    const file = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#d90368' } })
      .png()
      .toBuffer()
    const { url } = (
      await maker.post('/api/v1/media').set({ 'X-Featfolk': '1', 'Content-Type': 'image/png' }).send(file)
    ).body.data
    await partner.get(url).expect(404)
    const made = await send(maker, 'post', `collabs/${open.id}/drafts`, { title: 'Cut', image: url, url: '' })
    expect(made.status).toBe(201)
    await partner.get(url).expect(200)
    await stranger.get(url).expect(404)
    await request(app.app).get(url).expect(404)
    const draft = made.body.data.collabs.find((c: { id: string }) => c.id === open.id).drafts[0]
    const noted = await send(partner, 'post', `drafts/${draft.id}/notes`, { text: 'Nice', x: 1, y: 2 })
    const note = noted.body.data.collabs.find((c: { id: string }) => c.id === open.id).drafts[0].notes[0]
    await send(maker, 'put', `notes/${note.id}`, { done: true }).expect(200)
    await send(stranger, 'put', `notes/${note.id}`, { done: false }).expect(404)
    const campaign = { name: 'Drop', currency: 'INR', budget: 10, briefIds: [], collabIds: [open.id] }
    const grouped = await send(partner, 'post', 'campaigns', campaign).expect(201)
    const id = grouped.body.data.campaigns[0].id
    await send(partner, 'put', 'campaigns/' + id, { ...campaign, name: 'Drop two' }).expect(200)
    await send(partner, 'delete', 'campaigns/' + id).expect(200)
    await send(maker, 'post', `collabs/${open.id}/events`, {
      action: 'submit',
      url: 'https://example.org/a',
      version: 2,
    }).expect(200)
    const added = await send(maker, 'post', `collabs/${open.id}/results`, {
      url: 'https://youtu.be/abcdefghijk',
      views: 5,
    }).expect(201)
    const result = added.body.data.collabs.find((c: { id: string }) => c.id === open.id).results[0].id
    const refused = await send(maker, 'post', `results/${result}/check`).expect(409)
    expect(refused.body.error.message).toMatch(/Connect your YouTube/)
    await send(maker, 'delete', 'results/' + result).expect(200)
    // A local site has no mail service, so it neither offers email alerts nor accepts the choice.
    expect(state.noticePrefs).toEqual({ calls: true, reminders: true })
    await send(maker, 'put', 'me/notices', { calls: true, reminders: true, email: true }).expect(404)
  } finally {
    await app.settled()
    app.close()
  }
})

describe('email alerts', () => {
  const site = {
    operator: 'Operator',
    supportEmail: 'a@example.test',
    policyVersion: '1',
    payments: 'off',
  } as const
  let db: typeof store
  const sent: Delivery[] = []
  const mailer = { key: Buffer.alloc(32), send: async (item: Delivery) => void sent.push(item) }
  const go = () => sendAlert(db, mailer, site, 'https://site.example.test')
  beforeEach(() => {
    sent.length = 0
    db = openStore(':memory:', false)
    const from = store.one<{ fields: string }>('SELECT fields FROM people WHERE id=?', tara)!.fields
    for (const [id, role] of [
      ['maker', 'creator'],
      ['shop', 'brand'],
    ]) {
      db.run(
        'INSERT INTO people VALUES(?,?,?,?,?,0,?,?)',
        id,
        id + '@example.test',
        'x',
        id,
        role,
        from,
        new Date().toISOString(),
      )
      db.run('INSERT INTO member_security VALUES(?,?)', id, new Date().toISOString())
    }
  })
  afterEach(() => db.close())
  const pitch = (title: string) =>
    propose(db, 'shop', { recipientId: 'maker', makerId: 'maker', title, message: 'Secret plan', terms })
  const minutes = (n: number) => vi.setSystemTime(Date.now() + n * 60_000)
  it('says something is waiting, never what, and not more than once every three hours', async () => {
    pitch('Before asking')
    setAlerts(db, 'maker', true)
    minutes(30)
    expect(await go()).toBe(false)
    pitch('Hidden title')
    minutes(6)
    expect(await go()).toBe(false)
    minutes(6)
    expect(await go()).toBe(true)
    expect(sent).toMatchObject([
      {
        kind: 'alert',
        email: 'maker@example.test',
        count: 1,
        link: 'https://site.example.test/notifications',
      },
    ])
    expect(JSON.stringify(sent)).not.toMatch(/Hidden title|Secret plan|shop/)
    minutes(1)
    pitch('Another')
    minutes(60)
    expect(await go()).toBe(false)
    minutes(121)
    expect(await go()).toBe(true)
    minutes(600)
    expect(await go()).toBe(false)
    expect(sent).toHaveLength(2)
  })
  it('stays quiet for anyone who did not ask, has read it, or turned it off', async () => {
    pitch('One')
    minutes(60)
    expect(await go()).toBe(false)
    setAlerts(db, 'maker', true)
    pitch('Two')
    minutes(1)
    db.run('UPDATE notice_state SET read_to=?', new Date().toISOString())
    db.run("INSERT OR IGNORE INTO notice_state(person,read_to) VALUES('maker',?)", new Date().toISOString())
    minutes(60)
    expect(await go()).toBe(false)
    setAlerts(db, 'maker', false)
    pitch('Three')
    minutes(60)
    expect(await go()).toBe(false)
    expect(sent).toEqual([])
  })
  it('is worded plainly and says how to stop', async () => {
    const post = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', post)
    const send = resend({
      apiKey: 'k',
      from: 'f@example.test',
      operator: 'Operator',
      supportEmail: 's@example.test',
    })
    for (const count of [1, 3]) await send({ id: 'a', kind: 'alert', email: 'm@example.test', count })
    const bodies = (post.mock.calls as unknown as [string, RequestInit][]).map(([, init]) =>
      String(init.body),
    )
    expect(bodies[0]).toContain('1 new notification on')
    expect(bodies[1]).toContain('3 new notifications on')
    expect(bodies[1]).toContain('Turn them off')
  })
})
