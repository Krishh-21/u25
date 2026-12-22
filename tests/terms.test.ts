import { describe, expect, it } from 'vitest'
import { validateTerms, minorUnits } from '../server/terms.ts'
import type { Terms } from '../shared/contracts.ts'

const terms: Terms = {
  mode: 'mixed',
  currency: 'INR',
  fee: 8500,
  perk: 'Day pass and travel',
  payment: 'Within 10 days of approval',
  work: 'Deliver one 30 second edit',
  rights: 'Organic repost only, 30 days',
  credit: 'Credit both collaborators',
  due: '2035-05-01',
  revisions: 1,
  posting: false,
}

describe('The agreement describes what everyone gets', () => {
  it('stores money in minor units and keeps the cash fee distinct from the perk', () => {
    expect(minorUnits(19.99)).toBe(1999)
    expect(validateTerms(terms)).toEqual(terms)
  })
  it.each([0, -1, 1.234, 1_000_000_000, Infinity, NaN])('rejects invalid paid amounts %s', (fee) => {
    expect(() => validateTerms({ ...terms, fee })).toThrow()
  })
  it('requires an actual benefit and explicit payment timing on mixed offers', () => {
    expect(() => validateTerms({ ...terms, perk: '   ' })).toThrow()
    expect(() => validateTerms({ ...terms, payment: '' })).toThrow()
    expect(() => validateTerms({ ...terms, work: '' })).toThrow()
  })
  it('a gift cannot require a post, a licence, a revision or any work', () => {
    const gift = {
      ...terms,
      mode: 'gift' as const,
      payment: '',
      fee: 0,
      work: '',
      rights: '',
      revisions: 0,
      credit: '',
    }
    expect(validateTerms(gift)).toEqual(gift)
    for (const conflict of [
      { posting: true },
      { work: 'A video' },
      { rights: 'Ads' },
      { revisions: 1 },
      { fee: 500 },
      { credit: 'Tag us' },
    ]) {
      expect(() => validateTerms({ ...gift, ...conflict })).toThrow()
    }
  })
  it('prevents hidden cash, product, or missing credit on an unpaid proposal', () => {
    const unpaid = { ...terms, mode: 'unpaid' as const, payment: '', fee: 0, perk: '' }
    expect(validateTerms(unpaid)).toEqual(unpaid)
    for (const conflict of [{ fee: 1 }, { perk: 'Trip' }, { credit: '' }, { payment: 'Extra cash' }]) {
      expect(() => validateTerms({ ...unpaid, ...conflict })).toThrow()
    }
  })
  it('accepts a paid file delivery or a barter post and rejects impossible calendar dates', () => {
    expect(validateTerms({ ...terms, mode: 'paid', perk: '' }).posting).toBe(false)
    expect(validateTerms({ ...terms, mode: 'perks', fee: 0, payment: '', posting: true }).posting).toBe(true)
    expect(() => validateTerms({ ...terms, due: '2035-02-31' })).toThrow()
  })
})
