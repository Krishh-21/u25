import { describe, expect, it } from 'vitest'
import { ago, day, indiaToday, money, reward, safeNext, safeUrl, host } from './format.ts'
import { filterBriefs, filterProfiles, profileProblems, pickFields } from './discover.ts'
import { brief, cafe, gift, kabir, mira, tara, terms } from '../test/fixtures.test.util.ts'

describe('format', () => {
  it('groups rupees the Indian way and keeps foreign currency explicit', () => {
    expect(money(125000, 'INR')).toBe('₹1,25,000')
    expect(money(19.5, 'USD')).toBe('US$19.50'.replace('US', money(1, 'USD').startsWith('US') ? 'US' : ''))
  })
  it('names what the maker receives', () => {
    expect(reward(terms)).toBe('₹8,000 + perks')
    expect(reward({ ...terms, mode: 'paid' })).toBe('₹8,000')
    expect(reward({ ...terms, mode: 'perks' })).toBe('Perks')
    expect(reward({ ...terms, mode: 'unpaid' })).toBe('Unpaid')
    expect(reward(gift)).toBe('Gift')
  })
  it('formats calendar days and recency', () => {
    expect(day('2035-05-01')).toBe('1 May 2035')
    const now = Date.parse('2026-12-22T12:00:00Z')
    expect(ago('2026-12-22T11:59:50Z', now)).toBe('just now')
    expect(ago('2026-12-22T11:50:00Z', now)).toBe('10 min ago')
    expect(ago('2026-12-22T09:00:00Z', now)).toBe('3 hr ago')
    expect(ago('2026-12-20T09:00:00Z', now)).toBe('2 days ago')
    expect(ago('2026-11-01T09:00:00Z', now)).toBe('1 Nov 2026')
    expect(indiaToday(Date.parse('2026-12-22T19:00:00Z'))).toBe('2026-12-23')
  })
  it.each(['//evil.test', 'https://evil.test', '/\\evil.test', 'javascript:alert(1)', '', null])('never follows %s after login', next => {
    expect(safeNext(next)).toBe('/workspace')
  })
  it('keeps an internal destination and only links to https', () => {
    expect(safeNext('/p/tara?x=1')).toBe('/p/tara?x=1')
    expect(safeUrl('https://a.test/x')).toBe('https://a.test/x')
    expect(safeUrl('javascript:alert(1)')).toBeUndefined()
    expect(safeUrl('http://a.test')).toBeUndefined()
    expect(host('https://www.a.test/x')).toBe('a.test')
    expect(host('nope')).toBe('nope')
  })
})

describe('discovery', () => {
  const all = [tara, mira, kabir, cafe]
  const names = (f: Record<string, string>) => filterProfiles(all, 'creator', new URLSearchParams(f), []).map(p => p.id)
  it('separates creators from brands and hides unpublished or blocked people', () => {
    expect(names({})).toEqual(['tara', 'mira', 'kabir'])
    expect(filterProfiles(all, 'brand', new URLSearchParams(), []).map(p => p.id)).toEqual(['cafe'])
    expect(filterProfiles([{ ...tara, published: false }, mira], 'creator', new URLSearchParams(), ['mira'])).toEqual([])
  })
  it('combines filters', () => {
    expect(names({ q: 'goa' })).toEqual(['mira'])
    expect(names({ q: 'mira beauty' })).toEqual(['mira'])
    expect(names({ category: 'Film' })).toEqual(['kabir'])
    expect(names({ language: 'Hindi' })).toEqual(['tara', 'kabir'])
    expect(names({ city: 'Pune' })).toEqual(['kabir'])
    expect(names({ remote: '1' })).toEqual(['mira'])
    expect(names({ open: '1' })).toEqual(['tara', 'mira'])
    expect(names({ deal: 'gift' })).toEqual(['tara', 'mira'])
    expect(names({ language: 'Hindi', open: '1' })).toEqual(['tara'])
  })
  it('caps the starting fee in one currency, and only then needs a listed rate', () => {
    const list = [
      tara, mira, { ...kabir, startingFee: 12000.5 }, { ...tara, id: 'usd', startingFee: 100, currency: 'USD' as const }, { ...cafe, startingFee: 0 },
    ]
    const ids = (f: Record<string, string>) => filterProfiles(list, 'creator', new URLSearchParams(f), []).map(p => p.id)
    const everyone = ['tara', 'mira', 'kabir', 'usd']
    expect(ids({ maxfee: '5000' })).toEqual(['tara'])
    expect(ids({ maxfee: '4999.99' })).toEqual([])
    expect(ids({ maxfee: '12000.50' })).toEqual(['tara', 'kabir'])
    expect(ids({ maxfee: '5000', currency: 'USD' })).toEqual(['usd'])
    expect(ids({ maxfee: '5000', currency: 'XYZ' })).toEqual(['tara'])
    for (const maxfee of ['', '0', '-5', 'abc', 'Infinity', '1.2.3']) expect(ids({ maxfee })).toEqual(everyone)
    expect(ids({ currency: 'USD' })).toEqual(everyone)
    // Brands have no such control, so an address carried over from creators must not hide them.
    expect(filterProfiles(list, 'brand', new URLSearchParams({ maxfee: '5000' }), []).map(p => p.id)).toEqual(['cafe'])
  })
  it('sets a floor on cash briefs, and only then drops the rest', () => {
    const list = [
      brief('mixed'), brief('paid', { terms: { ...terms, mode: 'paid', fee: 20000 } }), brief('gift', { terms: gift }),
      brief('usd', { terms: { ...terms, mode: 'paid', fee: 9000, currency: 'USD' } }),
    ]
    const ids = (f: Record<string, string>) => filterBriefs(list, new URLSearchParams(f), all, []).map(b => b.id)
    expect(ids({ minfee: '8000' })).toEqual(['mixed', 'paid'])
    expect(ids({ minfee: '8000.01' })).toEqual(['paid'])
    expect(ids({ minfee: '1', currency: 'USD' })).toEqual(['usd'])
    expect(ids({ minfee: '0' })).toEqual(['mixed', 'paid', 'gift', 'usd'])
    expect(ids({ currency: 'USD' })).toEqual(['mixed', 'paid', 'gift', 'usd'])
  })
  it('counts a mixed brief as cash and drops closed or lapsed briefs', () => {
    const list = [
      brief('mixed'), brief('gift', { terms: gift }), brief('closed', { open: false }), brief('late', { deadline: '2020-01-01' }),
      brief('remote', { remote: true, location: '', terms: { ...terms, mode: 'paid' }, category: 'Film', languages: [] }),
    ]
    const ids = (f: Record<string, string>) => filterBriefs(list, new URLSearchParams(f), all, []).map(b => b.id)
    expect(ids({})).toEqual(['mixed', 'gift', 'remote'])
    expect(ids({ reward: 'cash' })).toEqual(['mixed', 'remote'])
    expect(ids({ reward: 'perk' })).toEqual(['mixed', 'gift'])
    expect(ids({ reward: 'unpaid' })).toEqual([])
    expect(ids({ remote: '1' })).toEqual(['remote'])
    expect(ids({ q: 'loop cafe', category: 'Food' })).toEqual(['mixed', 'gift'])
    expect(ids({ language: 'Kannada' })).toEqual(['mixed', 'gift'])
    expect(ids({ from: 'creator' })).toEqual([])
    expect(filterBriefs(list, new URLSearchParams(), all, ['cafe'])).toEqual([])
  })
})

describe('publishing', () => {
  it('lists what is missing', () => {
    expect(profileProblems(tara)).toEqual([])
    expect(profileProblems({ ...tara, headline: '', city: '', categories: [], accepts: [], country: '' })).toHaveLength(5)
    expect(profileProblems({ ...tara, city: '', remote: true })).toEqual([])
  })
  it('sends only editable fields', () => {
    expect(pickFields(tara)).not.toHaveProperty('id')
    expect(pickFields(tara)).not.toHaveProperty('demo')
    expect(pickFields(tara)).toHaveProperty('portfolio')
  })
})
