import { describe, expect, it } from 'vitest'
import type { Collab } from '../../../shared/contracts.ts'
import { perspective } from './collab.ts'

const base: Collab = {
  id: 'c', senderId: 'maker', recipientId: 'brand', proposerId: 'maker', makerId: 'maker', briefId: null, title: 'T',
  terms: {
    mode: 'mixed', currency: 'INR', fee: 10, perk: 'x', payment: 'x', work: 'x', rights: 'x', credit: '', due: '2035-01-01',
    revisions: 1, posting: false,
  },
  stage: 'pending', version: 1, history: [], cashReceived: false, perkReceived: false, revisionsUsed: 0, cancelBy: null,
  updatedAt: '', unread: false, blocked: false,
}
const maker = (over: Partial<Collab>) => perspective({ ...base, ...over }, 'maker')
const brand = (over: Partial<Collab>) => perspective({ ...base, ...over }, 'brand')
const gift = { ...base.terms, mode: 'gift' as const }

describe('what each person can do', () => {
  it('lets only the person who did not write the latest terms decide', () => {
    expect(brand({}).can).toMatchObject({ accept: true, decline: true, counter: true, withdraw: false })
    expect(maker({}).can).toMatchObject({ accept: false, decline: false, counter: false, withdraw: true })
    expect(maker({ proposerId: 'brand' }).can).toMatchObject({ accept: true, withdraw: false })
  })
  it('stops acceptance of expired terms while keeping the counter open', () => {
    const late = brand({ terms: { ...base.terms, due: '2020-01-01' } })
    expect(late.expired).toBe(true)
    expect(late.can).toMatchObject({ accept: false, counter: true, decline: true })
  })
  it('has no chat until terms are accepted', () => {
    expect(brand({}).can.message).toBe(false)
    for (const stage of ['active', 'submitted', 'completed'] as const) expect(brand({ stage }).can.message).toBe(true)
  })
  it('gives delivery to the maker and approval to the partner', () => {
    expect(maker({ stage: 'active' }).can.submit).toBe(true)
    expect(brand({ stage: 'active' }).can.submit).toBe(false)
    expect(brand({ stage: 'submitted' }).can).toMatchObject({ complete: true, revise: true })
    expect(brand({ stage: 'submitted', revisionsUsed: 1 }).can).toMatchObject({ complete: true, revise: false })
    expect(maker({ stage: 'submitted' }).can.complete).toBe(false)
  })
  it('needs no delivery for a gift', () => {
    expect(maker({ stage: 'active', terms: gift }).can).toMatchObject({ submit: false, perk: true, cash: false })
  })
  it('lets only the maker record receipts, once', () => {
    expect(maker({ stage: 'completed' }).can).toMatchObject({ cash: true, perk: true })
    expect(maker({ stage: 'completed', cashReceived: true, perkReceived: true }).can).toMatchObject({ cash: false, perk: false })
    expect(brand({ stage: 'completed' }).can).toMatchObject({ cash: false, perk: false })
  })
  it('pauses work during a cancellation request, apart from messages and receipts', () => {
    const c = { stage: 'submitted' as const, cancelBy: 'maker' }
    expect(brand(c).can).toMatchObject({ cancelAnswer: true, complete: false, revise: false, message: true })
    expect(maker(c).can).toMatchObject({ cancelAnswer: false, cancelRequest: false, cash: true })
  })
  it('allows one review each once complete', () => {
    expect(brand({ stage: 'completed' }).can.review).toBe(true)
    expect(brand({ stage: 'completed', history: [{ action: 'review', actorId: 'brand', at: '' }] }).can.review).toBe(false)
    expect(brand({ stage: 'active' }).can.review).toBe(false)
  })
  it('is read-only when blocked', () => {
    expect(Object.values(brand({ blocked: true, stage: 'active' }).can).some(Boolean)).toBe(false)
  })
  it('sorts by whose move it is', () => {
    expect(brand({}).bucket).toBe('you')
    expect(maker({}).bucket).toBe('waiting')
    expect(maker({ stage: 'active' }).bucket).toBe('going')
    expect(brand({ stage: 'submitted' }).bucket).toBe('you')
    expect(brand({ stage: 'active', cancelBy: 'maker' }).bucket).toBe('you')
    for (const stage of ['completed', 'declined', 'withdrawn', 'cancelled'] as const) expect(brand({ stage }).bucket).toBe('past')
    expect(brand({ blocked: true }).bucket).toBe('past')
  })
  it('knows who pays when a peer invites someone to make work', () => {
    const invited = perspective({ ...base, senderId: 'brand', recipientId: 'maker', proposerId: 'brand' }, 'maker')
    expect(invited).toMatchObject({ otherId: 'brand', payerId: 'brand', isMaker: true })
  })
})
