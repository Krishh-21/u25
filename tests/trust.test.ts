import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ZodError } from 'zod'
import { openStore } from '../server/db/store.ts'
import type { Store } from '../server/db/store.ts'
import { blankProfile, createPerson, editProfile } from '../server/people/profiles.ts'
import {
  cancelCheck,
  checkedIds,
  invalidateCheck,
  requestCheck,
  support,
  trustCommand,
  trustDetails,
} from '../server/trust/index.ts'

let db: Store
let creator: string
let brand: string
const url = 'https://example.test/portfolio'
const brandURL = 'https://example.test/company'
const disconnect = vi.fn()
const command = (...args: string[]) => trustCommand(db, args, disconnect)
const apply = (id = creator, link = url) => db.transaction(() => requestCheck(db, id, { url: link }))
const cancel = (id = creator) => db.transaction(() => cancelCheck(db, id))
const pending = () => trustDetails(db, creator).check!

beforeEach(() => {
  db = openStore(':memory:', false)
  creator = createPerson(
    db,
    'creator',
    {
      ...blankProfile('Creator One'),
      published: true,
      remote: true,
      headline: 'Fashion cuts',
      categories: ['Fashion'],
      links: [url],
    },
    { email: 'member@example.test', password: 'unusable' },
  )
  brand = createPerson(
    db,
    'brand',
    {
      ...blankProfile('Brand One'),
      published: true,
      remote: true,
      headline: 'Fashion studio',
      categories: ['Fashion'],
      links: [brandURL],
    },
    { email: 'company@example.test', password: 'unusable' },
  )
  disconnect.mockReset()
})
afterEach(() => db.close())

it('starts with no check, case or closure records for the new member', () => {
  expect(db.one('SELECT id FROM profile_checks WHERE person=?', creator)).toBeUndefined()
  expect(db.one('SELECT id FROM support_cases WHERE person=?', creator)).toBeUndefined()
  expect(db.one('SELECT person FROM closed_members WHERE person=?', creator)).toBeUndefined()
})

it('checks the name and unique proof from a published page before exposing only the approved ID', () => {
  apply()
  const item = pending()
  expect(item).toMatchObject({
    status: 'pending',
    url,
    proof: expect.stringMatching(/^featfolk-[a-f0-9]{24}$/),
  })
  expect(checkedIds(db)).toEqual(new Set())
  expect(trustDetails(db, brand)).toEqual({ cases: [] })
  expect(command('checks')).toEqual([
    {
      id: item.id,
      person: creator,
      role: 'creator',
      name: 'Creator One',
      url,
      createdAt: item.createdAt,
    },
  ])
  expect(() => command('approve', item.id, 'wrong')).toThrow(/proof/i)
  expect(() => command('approve', item.id)).toThrow()
  expect(() => apply()).toThrow(/already/i)
  expect(() => cancel(brand)).toThrow()
  command('approve', item.id, item.proof!)
  expect(command('checks')).toEqual([])
  expect(command('approvals')).toEqual([
    expect.objectContaining({
      id: item.id,
      name: 'Creator One',
      url,
      person: creator,
      decidedAt: expect.any(String),
    }),
  ])
  expect(checkedIds(db)).toEqual(new Set([creator]))
  expect(pending()).toEqual({
    id: item.id,
    url,
    status: 'approved',
    createdAt: item.createdAt,
    decidedAt: expect.any(String),
  })
  expect(() => command('approve', item.id, item.proof!)).toThrow()
  expect(() => cancel()).toThrow()
  expect(() => apply()).toThrow()
  expect(disconnect).not.toHaveBeenCalled()
  command('revoke', item.id, 'The public link changed hands.')
  expect(disconnect).toHaveBeenCalledExactlyOnceWith(db, creator)
  expect(pending()).toMatchObject({ status: 'revoked', note: 'The public link changed hands.' })
  expect(checkedIds(db)).toEqual(new Set())
  expect(() => command('revoke', item.id, 'Already revoked.')).toThrow()
  expect(() => command('approve', item.id, item.proof!)).toThrow()
  apply()
  expect(pending().proof).not.toBe(item.proof)
})

it('supports brand checks and rejects reused, cancelled or declined proof', () => {
  apply()
  const first = pending()
  apply(brand, brandURL)
  const company = trustDetails(db, brand).check!
  expect(company.proof).not.toBe(first.proof)
  cancel()
  expect(trustDetails(db, creator).check).toBeUndefined()
  expect(() => command('approve', first.id, first.proof!)).toThrow()
  expect(() => command('approve', company.id, first.proof!)).toThrow()
  expect(() => command('decline', company.id, ' ')).toThrow()
  command('decline', company.id, 'Please add the proof to the public page.')
  expect(trustDetails(db, brand).check).toMatchObject({
    status: 'declined',
    note: 'Please add the proof to the public page.',
  })
  expect(() => command('approve', company.id, company.proof!)).toThrow()
  apply(brand, brandURL)
  const next = trustDetails(db, brand).check!
  command('approve', next.id, next.proof!)
  expect(checkedIds(db)).toEqual(new Set([brand]))
})

it('accepts only the exact public HTTPS link and rejects imported authority or unsupported profiles', () => {
  const sample = createPerson(db, 'creator', blankProfile('Sample Folk'), { demoHandle: 'sample' })
  expect(() => apply('missing')).toThrow()
  expect(() => apply(sample)).toThrow()
  expect(() => requestCheck(db, creator, { url, status: 'approved' })).toThrow()
  expect(() => apply(creator, brandURL)).toThrow()
  expect(() => apply(creator, 'https://example.test/portfolio?claimed=true')).toThrow()
  expect(() => apply(creator, 'http://example.test/portfolio')).toThrow()
  expect(() => apply(creator, 'invalid')).toThrow(ZodError)
  for (const link of [
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://example.local',
    'https://example.test:81/photos',
  ]) {
    editProfile(db, creator, { links: [link] })
    expect(() => apply(creator, link)).toThrow()
  }
  editProfile(db, creator, { published: false, links: [url] })
  expect(() => apply()).toThrow(/publish/i)
  expect(command('checks')).toEqual([])
})

it('blocks direction overrides in page links and display names presented for operator approval', () => {
  const link = 'https://example.test/\u202etext'
  editProfile(db, creator, { links: [link] })
  expect(() => apply(creator, link)).toThrow()
  editProfile(db, creator, { links: [url], name: 'Test\u202eFake' })
  expect(() => apply()).toThrow()
  expect(command('checks')).toEqual([])
})

it('invalidates stale checks and refuses an operator decision if a name or link changed', () => {
  apply()
  const original = pending()
  editProfile(db, creator, { name: 'New Name' })
  expect(() => command('approve', original.id, original.proof!)).toThrow(/changed/i)
  db.transaction(() => invalidateCheck(db, creator))
  expect(pending()).toMatchObject({ status: 'revoked' })
  expect(pending()).not.toHaveProperty('proof')
  apply()
  const next = pending()
  command('approve', next.id, next.proof!)
  editProfile(db, creator, { links: [brandURL] })
  expect(checkedIds(db).has(creator)).toBe(false)
  db.transaction(() => invalidateCheck(db, creator))
  expect(pending().status).toBe('revoked')
})

it.each([url, 'https://EXAMPLE.test/portfolio/#name'])(
  'only allows one approved profile per claimed page, including %s',
  (link) => {
    apply()
    command('approve', pending().id, pending().proof!)
    editProfile(db, brand, { links: [link] })
    apply(brand, link)
    const request = trustDetails(db, brand).check!
    expect(() => command('approve', request.id, request.proof!)).toThrow(/already/i)
  },
)

it('rolls a revocation back if payout disconnection fails', () => {
  apply()
  command('approve', pending().id, pending().proof!)
  disconnect.mockImplementationOnce(() => {
    throw new Error('Payout update failed')
  })
  expect(() => command('revoke', pending().id, 'Moved to a new profile.')).toThrow(/payout/i)
  expect(checkedIds(db).has(creator)).toBe(true)
  expect(pending().status).toBe('approved')
})

it('limits repeated check requests even when cancelled', () => {
  for (let i = 0; i < 5; i++) {
    apply()
    cancel()
  }
  expect(() => apply()).toThrow(/requests/i)
  db.run("UPDATE profile_checks SET created_at='2000-01-01T00:00:00.000Z'")
  apply()
  expect(pending().status).toBe('pending')
})

const message = 'How can I change the public name on my profile?'
const ask = (text = message, topic = 'account') =>
  db.transaction(() => support(db, creator, { topic, message: text }))

it('keeps cases private and allows one operator answer against the open case ID', () => {
  ask()
  const [item] = trustDetails(db, creator).cases
  expect(item).toEqual({ id: expect.any(String), topic: 'account', message, createdAt: expect.any(String) })
  expect(trustDetails(db, brand).cases).toEqual([])
  expect(command('cases')).toEqual([
    { id: item.id, person: creator, topic: 'account', createdAt: item.createdAt },
  ])
  expect(command('case', item.id)).toEqual({ ...item, person: creator })
  expect(() => command('case', 'not-a-case')).toThrow()
  expect(() => command('answer', item.id, '')).toThrow()
  expect(() => command('answer', item.id, 'a'.repeat(2001))).toThrow()
  const answer = 'You can edit your name in the profile editor.'
  command('answer', item.id, answer)
  expect(command('cases')).toEqual([])
  expect(() => command('case', item.id)).toThrow()
  expect(() => command('answer', item.id, 'Already closed.')).toThrow()
  expect(trustDetails(db, creator).cases).toEqual([{ ...item, answer, resolvedAt: expect.any(String) }])
  ask('Please explain the export process.', 'privacy')
  expect(trustDetails(db, creator).cases[0].topic).toBe('privacy')
})

it('rejects invalid topics, authority fields, malformed messages and queue spam', () => {
  expect(() => support(db, creator, { topic: 'account', message, person: brand })).toThrow()
  expect(() => support(db, creator, { topic: 'account', message, answer: 'done' })).toThrow()
  expect(() => ask(message, 'administration')).toThrow()
  expect(() => ask('           ')).toThrow()
  expect(() => ask('x'.repeat(9))).toThrow()
  expect(() => ask('x'.repeat(2001))).toThrow()
  ask('x'.repeat(2000), 'safety')
  ask('x'.repeat(10), 'payment')
  for (let i = 0; i < 8; i++) ask('My support ticket ' + i)
  expect(() => ask()).toThrow(/requests/i)
  db.run("UPDATE support_cases SET created_at='2000-01-01T00:00:00.000Z'")
  ask()
  expect(command('cases')).toHaveLength(11)
})

it('fails closed on invalid operator commands and extra arguments', () => {
  expect(() => command('unknown')).toThrow()
  expect(() => command('override', 'check-id', 'admin')).toThrow()
  expect(() => command('checks', 'unexpected')).toThrow()
  expect(() => command('answer', 'wrong id', 'This should fail.')).toThrow()
  expect(() => command('revoke')).toThrow()
})
