import { describe, expect, it } from 'vitest'
import { validateTerms } from '../../../server/terms.ts'
import { modes } from '../../../shared/contracts.ts'
import type { Terms } from '../../../shared/contracts.ts'
import { blankTerms, changedTerms, cleanTerms, termsProblems } from './terms.ts'

const full: Terms = {
  mode: 'mixed', currency: 'INR', fee: 8000, perk: 'Lunch', payment: 'On approval', work: 'A film', rights: 'Reposts',
  credit: 'Tag me', due: '2035-05-01', revisions: 2, posting: true,
}

describe('terms form rules', () => {
  it.each(modes)('sends terms the server accepts after switching a full form to %s', mode => {
    const sent = cleanTerms({ ...full, mode })
    expect(termsProblems(sent)).toEqual({})
    expect(validateTerms(sent)).toEqual(sent)
  })
  it('strips every obligation from a gift', () => {
    expect(cleanTerms({ ...full, mode: 'gift' })).toEqual({
      mode: 'gift', currency: 'INR', fee: 0, perk: 'Lunch', payment: '', work: '', rights: '', credit: '',
      due: '2035-05-01', revisions: 0, posting: false,
    })
  })
  it('names each missing field', () => {
    expect(Object.keys(termsProblems({ ...blankTerms('INR'), mode: 'mixed' })).sort())
      .toEqual(['due', 'fee', 'payment', 'perk', 'rights', 'work'])
    expect(termsProblems({ ...full, mode: 'unpaid', credit: ' ' })).toHaveProperty('credit')
    expect(Object.keys(termsProblems({ ...blankTerms('USD'), mode: 'gift' })).sort()).toEqual(['due', 'perk'])
  })
  it.each([0, -4, NaN, 1.234, 100_000_000])('rejects a fee of %s', fee => {
    expect(termsProblems({ ...full, fee })).toHaveProperty('fee')
  })
  it('rejects past dates and a due date ahead of the brief deadline', () => {
    expect(termsProblems({ ...full, due: '2020-01-01' }).due).toMatch(/today or later/)
    expect(termsProblems(full, { notBefore: '2035-06-01' }).due).toMatch(/after applications close/)
  })
  it('limits revisions to whole rounds up to ten', () => {
    expect(termsProblems({ ...full, revisions: 11 })).toHaveProperty('revisions')
    expect(termsProblems({ ...full, revisions: 1.5 })).toHaveProperty('revisions')
  })
  it('lists what changed between two versions', () => {
    expect(changedTerms(full, { ...full, fee: 9000, rights: '60 days' })).toEqual(['fee', 'rights'])
    expect(changedTerms(undefined, full)).toEqual([])
  })
})
