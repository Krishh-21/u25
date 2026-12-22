import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../server/app.ts'
import type { BriefDraft, Collab, Decision, Proposal, Role, Snapshot, Terms } from '../shared/contracts.ts'

let service: ReturnType<typeof createApp>
beforeEach(() => {
  service = createApp({ database: ':memory:', demo: false, rateLimit: false })
})
afterEach(() => service.close())

const mixed: Terms = {
  mode: 'mixed',
  currency: 'INR',
  fee: 8250.75,
  payment: 'Within seven days of approval',
  perk: 'Tasting for two at the café',
  work: 'Film and edit a 30-second café tour',
  credit: 'Tag the filmmaker and the café',
  rights: 'Organic reuse for 30 days, no ads',
  due: '2035-06-30',
  revisions: 1,
  posting: true,
}
const pitch = (recipientId: string, makerId: string, terms = mixed): Proposal => ({
  recipientId,
  makerId,
  terms,
  title: 'Morning in Pune',
  message: 'Can we tell the story behind this neighbourhood?',
})

async function ok(call: request.Test): Promise<Snapshot> {
  const response = await call
  expect(response.ok, response.text).toBe(true)
  expect(response.body.success).toBe(true)
  return response.body.data
}

async function rejected(call: request.Test, status?: number) {
  const response = await call
  expect(response.status).toBeGreaterThanOrEqual(400)
  expect(response.status).toBeLessThan(500)
  if (status) expect(response.status).toBe(status)
  expect(response.body).toMatchObject({
    success: false,
    error: { code: expect.any(String), message: expect.any(String) },
  })
}

function session() {
  const agent = request.agent(service.app)
  const send = (method: 'post' | 'put' | 'delete' | 'patch', path: string, body?: object) => {
    const call = agent[method]('/api/v1/' + path).set('X-Featfolk', '1')
    return body ? call.send(body) : call
  }
  const event = (deal: Collab, decision: Omit<Decision, 'version'>) =>
    send('post', 'collabs/' + deal.id + '/events', { ...decision, version: deal.version })
  return {
    send,
    event,
    state: () => ok(agent.get('/api/v1/state')),
    propose: (proposal: Proposal) => send('post', 'collabs', proposal),
    decide: async (deal: Collab, decision: Omit<Decision, 'version'>) => {
      const snapshot = await ok(event(deal, decision))
      const latest = snapshot.collabs.find((c) => c.id === deal.id)
      expect(latest?.version).toBeGreaterThan(deal.version)
      return latest!
    },
  }
}

async function member(name: string, role: Role = 'creator') {
  const client = session()
  await ok(
    client.send('post', 'auth/register', {
      role,
      name,
      email: name.toLowerCase() + '@example.test',
      password: 'Local fixture only 45',
    }),
  )
  const result = await ok(
    client.send('patch', 'me', {
      headline: 'Pune food stories',
      city: 'Pune',
      categories: ['Food'],
      languages: ['मराठी', 'English'],
      published: true,
    }),
  )
  expect(result.me).toMatchObject({ role, published: true })
  return { ...client, id: result.me!.id }
}

describe('Private collaboration agreements', () => {
  it('keeps both offers, moves decision authority to the latest recipient, and rejects stale acceptance', async () => {
    const maker = await member('Mira')
    const brand = await member('Cafe', 'brand')
    const outsider = await member('Lina')
    const submitted = pitch(brand.id, maker.id)
    const [offer] = (await ok(maker.propose(submitted))).collabs
    expect(offer).toMatchObject({ makerId: maker.id, proposerId: maker.id, terms: mixed, stage: 'pending' })
    expect((await brand.state()).collabs[0].unread).toBe(true)
    const read = await ok(brand.send('put', 'collabs/' + offer.id + '/read', { version: offer.version }))
    expect(read.collabs[0]).toMatchObject({ unread: false, version: offer.version })
    expect((await outsider.state()).collabs).toEqual([])
    expect((await session().state()).collabs).toEqual([])
    await rejected(outsider.event(offer, { action: 'accept' }))
    await rejected(maker.event(offer, { action: 'accept' }))
    await rejected(brand.event(offer, { action: 'message', text: 'Before we agree' }))
    const terms = { ...mixed, fee: 9250, rights: 'Organic reuse for 60 days, no ads' }
    const counter = await brand.decide(offer, {
      action: 'counter',
      terms,
      text: 'Can we share it for another month?',
    })
    expect(counter).toMatchObject({ proposerId: brand.id, makerId: maker.id, stage: 'pending', terms })
    expect(counter.history.map((item) => item.terms)).toEqual([mixed, terms])
    await rejected(maker.event(offer, { action: 'accept' }), 409)
    await rejected(brand.event(counter, { action: 'accept' }))
    const agreed = await maker.decide(counter, { action: 'accept' })
    expect(agreed.stage).toBe('active')
    expect((await brand.state()).collabs[0]).toMatchObject({
      stage: 'active',
      terms,
      version: agreed.version,
    })
    await rejected(brand.event(agreed, { action: 'counter', terms: mixed, text: 'Change the agreement' }))
  })

  it('separates messages, revisions, final approval, receipt confirmations and public reviews', async () => {
    const brand = await member('Bakery', 'brand')
    const maker = await member('Meera')
    const [offer] = (await ok(brand.propose(pitch(maker.id, maker.id)))).collabs
    const agreed = await maker.decide(offer, { action: 'accept' })
    const message = await brand.decide(agreed, { action: 'message', text: 'Meet at the side door ☕' })
    expect((await maker.state()).collabs[0].history.at(-1)?.text).toBe('Meet at the side door ☕')
    await rejected(brand.event(message, { action: 'perk-received' }))
    const tasted = await maker.decide(message, { action: 'perk-received' })
    expect(tasted).toMatchObject({ perkReceived: true, cashReceived: false, stage: 'active' })
    await rejected(maker.event(tasted, { action: 'perk-received' }))
    await rejected(maker.event(tasted, { action: 'review', stars: 5, text: 'Too early' }))
    await rejected(brand.event(tasted, { action: 'submit', url: 'https://example.org/unauthorised' }))
    await rejected(maker.event(tasted, { action: 'submit', url: 'http://example.org/unsafe' }))
    const first = await maker.decide(tasted, { action: 'submit', url: 'https://example.org/v1' })
    expect(first.stage).toBe('submitted')
    await rejected(maker.event(first, { action: 'complete' }))
    const revise = await brand.decide(first, { action: 'revise', text: 'Please shorten the opening.' })
    expect(revise).toMatchObject({ revisionsUsed: 1, stage: 'active' })
    const final = await maker.decide(revise, {
      action: 'submit',
      url: 'https://example.org/v2',
      text: 'New opening',
    })
    await rejected(brand.event(final, { action: 'revise', text: 'Beyond the revision limit' }))
    const approved = await brand.decide(final, { action: 'complete' })
    expect(approved).toMatchObject({ stage: 'completed', cashReceived: false })
    expect(approved.history.filter((e) => e.action === 'submit').map((e) => e.url)).toEqual([
      'https://example.org/v1',
      'https://example.org/v2',
    ])
    await rejected(brand.event(approved, { action: 'cash-received' }))
    const paid = await maker.decide(approved, { action: 'cash-received' })
    expect(paid).toMatchObject({ stage: 'completed', cashReceived: true, perkReceived: true })
    await rejected(maker.event(paid, { action: 'cash-received' }))
    const rating = { action: 'review', text: 'Great communication', stars: 5 } as const
    const rated = await brand.decide(paid, rating)
    await rejected(brand.event(rated, rating))
    expect((await session().state()).reviews).toEqual([])
    await maker.decide(rated, { action: 'review', text: 'Very clear brief', stars: 4 })
    const visitor = await session().state()
    expect(visitor.reviews).toHaveLength(2)
    expect(visitor.reviews).toContainEqual(
      expect.objectContaining({ authorId: brand.id, profileId: maker.id, stars: 5 }),
    )
    expect(visitor.profiles.find((p) => p.id === maker.id)?.completed).toBe(1)
    expect(JSON.stringify(visitor)).not.toContain('Meet at the side door')
  })

  it('allows a creator to request a gift with no required work and complete it by acknowledging receipt', async () => {
    const maker = await member('Tara')
    const brand = await member('Studio', 'brand')
    const gift: Terms = {
      ...mixed,
      mode: 'gift',
      fee: 0,
      payment: '',
      work: '',
      credit: '',
      rights: '',
      posting: false,
      revisions: 0,
    }
    await rejected(maker.propose(pitch(brand.id, maker.id, { ...gift, posting: true })))
    const [offer] = (await ok(maker.propose(pitch(brand.id, maker.id, gift)))).collabs
    const active = await brand.decide(offer, { action: 'accept' })
    await rejected(maker.event(active, { action: 'submit', url: 'https://example.org/post' }))
    await rejected(maker.event(active, { action: 'cash-received' }))
    await rejected(brand.event(active, { action: 'complete' }))
    const received = await maker.decide(active, { action: 'perk-received' })
    expect(received).toMatchObject({ stage: 'completed', perkReceived: true, cashReceived: false })
  })

  it('requires both peers to cancel, including when the invited peer is the maker', async () => {
    const stylist = await member('Asha')
    const photographer = await member('Ravi')
    const unpaid: Terms = {
      ...mixed,
      mode: 'unpaid',
      payment: '',
      fee: 0,
      perk: '',
      work: 'I style, you shoot.',
    }
    const [offer] = (await ok(stylist.propose(pitch(photographer.id, photographer.id, unpaid)))).collabs
    const active = await photographer.decide(offer, { action: 'accept' })
    const cancel = await stylist.decide(active, { action: 'cancel-request', text: 'Can we call it off?' })
    expect(cancel.cancelBy).toBe(stylist.id)
    await rejected(stylist.event(cancel, { action: 'cancel-accept' }))
    await rejected(photographer.event(cancel, { action: 'submit', url: 'https://example.org/file' }))
    const resume = await photographer.decide(cancel, { action: 'cancel-reject' })
    expect(resume).toMatchObject({ stage: 'active', cancelBy: null })
    const again = await photographer.decide(resume, { action: 'cancel-request', text: 'Location is closed.' })
    const cancelled = await stylist.decide(again, { action: 'cancel-accept' })
    expect(cancelled.stage).toBe('cancelled')
    await rejected(photographer.event(cancelled, { action: 'submit', url: 'https://example.org/late' }))
  })

  it('enforces recipient preferences, roles and decision rights for direct requests', async () => {
    const brand = await member('Label', 'brand')
    const other = await member('Cafe', 'brand')
    const creator = await member('Anika')
    await rejected(brand.propose(pitch(other.id, brand.id)))
    await rejected(creator.propose(pitch(creator.id, creator.id)))
    await rejected(brand.propose(pitch(creator.id, brand.id)))
    await rejected(brand.propose(pitch(creator.id, other.id)))
    const paid: Terms = { ...mixed, currency: 'USD', fee: 150, mode: 'paid', perk: '' }
    await ok(creator.send('patch', 'me', { accepts: ['paid'], available: false }))
    await rejected(brand.propose(pitch(creator.id, creator.id, paid)))
    await ok(creator.send('patch', 'me', { available: true }))
    await rejected(brand.propose(pitch(creator.id, creator.id)))
    const [offer] = (await ok(brand.propose(pitch(creator.id, creator.id, paid)))).collabs
    expect(offer.terms).toEqual(paid)
    await rejected(creator.event(offer, { action: 'withdraw' }))
    expect((await brand.decide(offer, { action: 'withdraw' })).stage).toBe('withdrawn')
    const [next] = (await ok(other.propose(pitch(creator.id, creator.id, paid)))).collabs
    expect((await creator.decide(next, { action: 'decline' })).stage).toBe('declined')
  })

  it('blocks further contact both ways, retaining private history and allowing unblock', async () => {
    const maker = await member('Kabir')
    const peer = await member('Dev')
    const [offer] = (await ok(maker.propose(pitch(peer.id, maker.id)))).collabs
    const agreed = await peer.decide(offer, { action: 'accept' })
    const reason = 'Please check this unusual collaboration.'
    await ok(peer.send('post', 'reports', { profileId: maker.id, collabId: agreed.id, reason }))
    const blocked = await ok(peer.send('put', 'blocks/' + maker.id))
    expect(blocked.blocked).toContain(maker.id)
    expect(blocked.collabs[0]).toMatchObject({ id: agreed.id, blocked: true, history: agreed.history })
    const otherSide = await maker.state()
    expect(JSON.stringify(otherSide)).not.toContain(reason)
    expect(otherSide.collabs[0].blocked).toBe(true)
    await rejected(maker.event(otherSide.collabs[0], { action: 'message', text: 'Cannot send this' }))
    await rejected(peer.event(blocked.collabs[0], { action: 'message', text: 'Cannot send this either' }))
    await rejected(maker.propose({ ...pitch(peer.id, maker.id), title: 'A different offer' }))
    const unblocked = await ok(peer.send('delete', 'blocks/' + maker.id))
    expect(unblocked.blocked).not.toContain(maker.id)
    expect(unblocked.collabs[0].blocked).toBe(false)
  })
})

describe('Public opportunities and private applications', () => {
  const brief: BriefDraft = {
    title: 'Neighbourhood food stories',
    description: 'A new café needs a behind-the-scenes mini film.',
    category: 'Food',
    location: 'Pune',
    remote: false,
    languages: ['English', 'मराठी'],
    image: '',
    deadline: '2035-06-10',
    terms: mixed,
  }

  it('allows one application per creator, private shortlisting, and continued negotiation after intake closes', async () => {
    const brand = await member('Cafe', 'brand')
    const maker = await member('Anika')
    const late = await member('Dev')
    const [listing] = (await ok(brand.send('post', 'briefs', brief))).briefs
    expect(listing).toMatchObject({ ownerId: brand.id, open: true, applicants: 0 })
    const apply = { ...pitch(brand.id, maker.id), briefId: listing.id }
    await rejected(maker.send('post', 'briefs/' + listing.id + '/close'))
    await rejected(maker.propose({ ...apply, recipientId: late.id }))
    const [submitted] = (await ok(maker.propose(apply))).collabs
    expect(submitted.briefId).toBe(listing.id)
    await rejected(maker.propose(apply))
    expect((await brand.state()).briefs[0].applicants).toBe(1)
    const shortlist = await ok(brand.send('put', 'saved/' + submitted.id))
    expect(shortlist.saved).toContain(submitted.id)
    expect((await maker.state()).saved).toEqual([])
    await rejected(late.send('put', 'saved/' + submitted.id))
    const closed = await ok(brand.send('post', 'briefs/' + listing.id + '/close'))
    expect(closed.briefs[0].open).toBe(false)
    await rejected(late.propose({ ...apply, makerId: late.id }))
    expect((await brand.decide(submitted, { action: 'accept' })).stage).toBe('active')
  })

  it('allows creator-led calls but only creators may apply and the applicant must make the work', async () => {
    const owner = await member('Isha')
    const applicant = await member('Kai')
    const brand = await member('Soda', 'brand')
    await rejected(owner.send('post', 'briefs', { ...brief, deadline: '2035-07-01' }))
    const terms: Terms = { ...mixed, mode: 'perks', fee: 0, payment: '' }
    const [posted] = (await ok(owner.send('post', 'briefs', { ...brief, terms }))).briefs
    const apply = { ...pitch(owner.id, applicant.id, terms), briefId: posted.id }
    await rejected(brand.propose({ ...apply, makerId: owner.id }))
    await rejected(owner.propose({ ...apply, makerId: owner.id }))
    await rejected(applicant.propose({ ...apply, makerId: owner.id }))
    const [valid] = (await ok(applicant.propose(apply))).collabs
    expect(valid).toMatchObject({ stage: 'pending', makerId: applicant.id, recipientId: owner.id })
  })
})
