import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as store from '../server/db/store.ts'
import { sharePage } from '../server/sharing.ts'
import type { Terms } from '../shared/contracts.ts'
import type { Store } from '../server/db/store.ts'
import { openStore, now } from '../server/db/store.ts'
import { blankProfile, createPerson, editProfile, person } from '../server/people/profiles.ts'
import { publishBrief } from '../server/market/briefs.ts'
import { getRecord, inbox } from '../server/market/history.ts'
import { propose, decide } from '../server/market/negotiation.ts'
import { block, report, save } from '../server/market/safety.ts'
import { snapshot } from '../server/market/snapshot.ts'
import { closeMember, requestCheck, support, trustCommand, trustDetails } from '../server/trust/index.ts'

let db: Store
let member: string
let partner: string
const page = 'https://example.test/reel'
const email = 'member@example.test'
const terms: Terms = {
  mode: 'unpaid',
  currency: 'INR',
  fee: 0,
  perk: '',
  payment: '',
  work: 'Publish a reel',
  rights: 'Organic only',
  credit: 'Name both parties',
  due: '2099-12-31',
  revisions: 0,
  posting: true,
}

beforeEach(() => {
  db = openStore(':memory:', false)
  const fields = {
    ...blankProfile('Creator One'),
    published: true,
    available: true,
    remote: true,
    links: [page],
    headline: 'Fashion edits for shoots',
    categories: ['Fashion'],
  }
  member = createPerson(db, 'creator', fields, { email, password: 'old' })
  partner = createPerson(
    db,
    'creator',
    { ...fields, name: 'Studio Two', links: [] },
    { email: 'partner@example.test', password: 'other' },
  )
})
afterEach(() => db.close())

function invite(sender = member, title = 'Fashion shoot', briefId?: string) {
  const recipientId = sender === member ? partner : member
  return propose(db, sender, {
    recipientId,
    makerId: sender,
    briefId,
    title,
    message: 'Let’s work together.',
    terms,
  }).id
}
const act = (actor: string, id: string, extra: object) =>
  decide(db, actor, id, { version: getRecord(db, id, actor).version, ...extra })
const close = (id = member) => db.transaction(() => closeMember(db, id))
const listing = () =>
  publishBrief(db, member, {
    title: 'New summer edit',
    description: 'Show the outdoor collection.',
    category: 'Fashion',
    location: '',
    remote: true,
    languages: [],
    image: '',
    deadline: terms.due,
    terms,
  })

it('declines or withdraws pending offers based on the latest proposer, including blocked contacts', () => {
  const briefId = listing()
  const mine = invite()
  const inbound = invite(partner, 'Incoming')
  const counter = invite(member, 'Negotiating')
  const viaListing = invite(partner, 'Incoming', briefId)
  act(partner, counter, { action: 'counter', text: 'Change the work.', terms })
  block(db, partner, member, true)
  close()
  const history = inbox(db, partner, new Set())
  expect(history).toHaveLength(4)
  expect(history.find((c) => c.id === mine)).toMatchObject({ stage: 'withdrawn', version: 2 })
  expect(history.find((c) => c.id === inbound)).toMatchObject({ stage: 'declined', version: 2 })
  expect(history.find((c) => c.id === counter)).toMatchObject({ stage: 'declined', version: 3 })
  expect(history.find((c) => c.id === viaListing)).toMatchObject({
    stage: 'declined',
    version: 2,
    briefId: null,
  })
  for (const record of history) {
    expect(record.history.at(-1)).toMatchObject({
      actorId: member,
      action: record.id === mine ? 'withdraw' : 'decline',
    })
  }
  expect(db.one('SELECT 1 FROM briefs WHERE owner=?', member)).toBeUndefined()
  expect(db.one('PRAGMA foreign_key_check')).toBeUndefined()
})

it('refuses to close accounts with active, submitted or cancelling work before changing any rows', () => {
  const id = invite()
  const draft = invite(partner, 'Other project')
  act(partner, id, { action: 'accept' })
  expect(() => close()).toThrow(/finish|resolve/i)
  expect(() => close(partner)).toThrow(/finish|resolve/i)
  act(member, id, { action: 'submit', url: page })
  expect(() => close()).toThrow(/finish|resolve/i)
  act(member, id, { action: 'cancel-request', text: 'Schedule changed.' })
  expect(() => close()).toThrow(/finish|resolve/i)
  expect(getRecord(db, draft, partner)).toMatchObject({ stage: 'pending', version: 1 })
  expect(person(db, member).published).toBe(true)
  act(partner, id, { action: 'cancel-accept' })
  close()
  expect(getRecord(db, id, partner).stage).toBe('cancelled')
})

it('removes identity, media, saved references, sessions and case history while preserving necessary counterpart records', () => {
  const id = invite()
  act(partner, id, { action: 'accept' })
  act(member, id, { action: 'submit', url: page })
  act(partner, id, { action: 'complete' })
  act(member, id, { action: 'review', stars: 5, text: 'Great work.' })
  act(partner, id, { action: 'review', stars: 4, text: 'Clear and quick.' })
  expect(snapshot(db, undefined, false).reviews).toHaveLength(2)
  const brief = listing()
  save(db, member, partner, true)
  save(db, partner, member, true)
  save(db, partner, brief, true)
  save(db, partner, id, true)
  report(db, partner, { profileId: member, collabId: id, reason: 'Please investigate.' })
  requestCheck(db, member, { url: page })
  const originalHandle = person(db, member).handle
  for (const topic of ['account', 'privacy', 'safety', 'payment']) {
    support(db, member, { topic, message: 'Please explain the policy.' })
  }
  const disconnect = vi.fn()
  const [processed] = trustDetails(db, member).cases
  trustCommand(db, ['answer', processed.id, 'This was handled.'], disconnect)
  db.run("INSERT INTO sessions VALUES('temp',?,?)", member, Date.now() + 100000)
  db.run("INSERT INTO recovery VALUES(?,'disabled',?)", member, now())
  db.run("INSERT INTO media VALUES('img_1234',?,?,?)", member, Buffer.from('blank'), now())
  editProfile(db, member, {
    avatar: '/api/v1/media/img_1234',
    portfolio: [{ title: 'My reel', role: 'Editor', image: '', url: page }],
  })
  block(db, member, partner, true)
  close()
  expect(db.one('SELECT person FROM closed_members WHERE person=?', member)).toEqual({ person: member })
  const identity = db.one<{ password: string; email: string; handle: string; fields: string }>(
    'SELECT password,email,handle,fields FROM people WHERE id=?',
    member,
  )!
  expect(identity.password).not.toBe('old')
  expect(identity.email).not.toContain('@')
  expect(identity.handle).not.toContain(originalHandle)
  expect(identity.fields).not.toContain('Creator One')
  expect(identity.fields).not.toContain(page)
  expect(person(db, member)).toMatchObject({
    published: false,
    available: false,
    avatar: '',
    portfolio: [],
    links: [],
    startingFee: 0,
  })
  for (const table of ['sessions', 'recovery', 'seen', 'profile_checks']) {
    expect(db.one('SELECT 1 FROM ' + table + ' WHERE person=?', member)).toBeUndefined()
  }
  expect(db.one('SELECT 1 FROM media WHERE owner=?', member)).toBeUndefined()
  expect(db.one('SELECT 1 FROM blocks WHERE person=? OR target=?', member, member)).toBeUndefined()
  expect(db.all('SELECT person,target FROM saved')).toEqual([{ person: partner, target: id }])
  expect(db.all('SELECT author,target,collab FROM reports')).toEqual([
    { author: partner, target: member, collab: id },
  ])
  expect(trustDetails(db, member).cases.map((c) => c.topic)).toEqual(['safety'])
  const [remaining] = trustDetails(db, member).cases
  expect(trustCommand(db, ['answer', remaining.id, 'Reviewed account history.'], disconnect)).toMatch(
    /cannot receive/i,
  )
  expect(trustDetails(db, member).cases).toEqual([])
  const publicView = snapshot(db, undefined, false)
  expect(publicView.reviews).toEqual([])
  expect(publicView.profiles.map((p) => p.id)).toEqual([partner])
  expect(publicView.briefs).toEqual([])
  expect(inbox(db, partner, new Set())[0].history).toHaveLength(6)
  expect(snapshot(db, partner, false).collabs[0].blocked).toBe(true)
  expect(() => act(partner, id, { action: 'message', text: 'Is anyone there?' })).toThrow(/blocked/i)
  expect(() =>
    support(db, member, { topic: 'privacy', message: 'Try asking from a closed account.' }),
  ).toThrow()
  const replacement = createPerson(db, 'creator', blankProfile('New account'), { email, password: 'new' })
  expect(inbox(db, replacement, new Set())).toEqual([])
  expect(db.one('PRAGMA foreign_key_check')).toBeUndefined()
})

it('keeps completed external fee terms even without a manual receipt yet', () => {
  const record = propose(db, partner, {
    recipientId: member,
    makerId: member,
    title: 'Illustrated book cover',
    message: 'Let’s do a cover.',
    terms: { ...terms, mode: 'paid', fee: 2400, payment: 'By direct bank transfer in one week.' },
  })
  act(member, record.id, { action: 'accept' })
  act(member, record.id, { action: 'submit', url: page })
  act(partner, record.id, { action: 'complete' })
  close()
  expect(getRecord(db, record.id, partner)).toMatchObject({
    stage: 'completed',
    terms: { fee: 2400 },
    cashReceived: false,
  })
})

it('rejects repeated closure, missing people and shared sample profiles', () => {
  expect(() => close('missing')).toThrow()
  const demo = createPerson(db, 'brand', blankProfile('Demo Account'), { demoHandle: 'demo' })
  expect(() => close(demo)).toThrow(/member/i)
  close()
  expect(() => close()).toThrow()
})

it('reserves the old public URL across roles without keeping a name or an account association', () => {
  const retired = person(db, member).handle
  const pageFor = (handle: string) =>
    sharePage(db, '<head></head>', '/p/' + handle, 'https://example.test', false)
  expect(pageFor(retired)).toContain('Creator One')
  close()
  const entries = db.all<{ digest: string }>('SELECT * FROM retired_handles')
  expect(entries).toEqual([{ digest: expect.stringMatching(/^[a-f0-9]{64}$/) }])
  expect(JSON.stringify(entries)).not.toContain(retired)
  const replacement = createPerson(
    db,
    'brand',
    { ...blankProfile('CrÉator One'), published: true },
    { email, password: 'test' },
  )
  const replacementHandle = person(db, replacement).handle
  expect(replacementHandle).toMatch(/^creator-one-[a-f0-9]{8}$/)
  expect(pageFor(retired)).toContain('noindex')
  expect(pageFor(retired)).not.toContain('og:title')
  expect(pageFor(replacementHandle)).toContain('CrÉator One')
  expect(() => createPerson(db, 'brand', blankProfile('Sample'), { demoHandle: retired })).toThrow()
})

it('checks all generated fallback slugs against existing and retired URLs', () => {
  const occupied = createPerson(db, 'creator', blankProfile('Creator One c0ffee01'), {
    email: 'first@example.test',
    password: 'test',
  })
  expect(person(db, occupied).handle).toBe('creator-one-c0ffee01')
  close(occupied)
  createPerson(db, 'brand', blankProfile('Creator One c0ffee02'), {
    email: 'second@example.test',
    password: 'test',
  })
  const ids = vi
    .spyOn(store, 'identifier')
    .mockReturnValueOnce('f_c0ffee01')
    .mockReturnValueOnce('f_c0ffee02')
    .mockReturnValueOnce('f_c0ffee03')
  try {
    const next = createPerson(db, 'creator', blankProfile('Creator One'), {
      email: 'third@example.test',
      password: 'test',
    })
    expect(person(db, next).handle).toBe('creator-one-c0ffee03')
  } finally {
    ids.mockRestore()
  }
})

it('keeps all changes inside the password-confirmation transaction', () => {
  const id = invite()
  expect(() =>
    db.transaction(() => {
      closeMember(db, member)
      throw new Error('Additional step failed')
    }),
  ).toThrow('Additional step failed')
  expect(person(db, member)).toMatchObject({ name: 'Creator One', published: true })
  expect(getRecord(db, id, partner)).toMatchObject({ stage: 'pending', version: 1 })
  expect(db.one('SELECT 1 FROM closed_members WHERE person=?', member)).toBeUndefined()
  expect(db.one('SELECT 1 FROM retired_handles')).toBeUndefined()
})
