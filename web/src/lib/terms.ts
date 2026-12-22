import type { Currency, Terms } from '../../../shared/contracts.ts'
import { day, hasCash, hasPerk, indiaToday } from './format.ts'

export type TermField = Exclude<keyof Terms, 'mode' | 'currency' | 'posting'>
export type Problems = Partial<Record<TermField, string>>
export const limits = { perk: 500, payment: 300, work: 1200, rights: 500, credit: 300 } as const
const MAX_FEE = 99_999_999.99

export function blankTerms(currency: Currency): Terms {
  return {
    mode: 'paid', currency, fee: 0, perk: '', payment: '', work: '', rights: '', credit: '', due: '', revisions: 1, posting: false,
  }
}

/** Drops anything the chosen deal type cannot carry, so a hidden field never becomes an obligation. */
export function cleanTerms(t: Terms): Terms {
  const gift = t.mode === 'gift'
  return {
    mode: t.mode,
    currency: t.currency,
    fee: hasCash(t.mode) ? t.fee : 0,
    perk: hasPerk(t.mode) ? t.perk.trim() : '',
    payment: hasCash(t.mode) ? t.payment.trim() : '',
    work: gift ? '' : t.work.trim(),
    rights: gift ? '' : t.rights.trim(),
    credit: gift ? '' : t.credit.trim(),
    due: t.due,
    revisions: gift ? 0 : t.revisions,
    posting: gift ? false : t.posting,
  }
}

export function termsProblems(terms: Terms, { notBefore = '' } = {}): Problems {
  const t = cleanTerms(terms)
  const problems: Problems = {}
  if (hasCash(t.mode)) {
    if (!(t.fee > 0)) problems.fee = 'Add an amount above zero.'
    else if (t.fee > MAX_FEE) problems.fee = 'That is above the limit of 9,99,99,999.99.'
    else if (Math.round(t.fee * 100) / 100 !== t.fee) problems.fee = 'Use up to two decimals.'
    if (!t.payment) problems.payment = 'Say when the money is due.'
  }
  if (hasPerk(t.mode) && !t.perk) problems.perk = 'Describe the perk and how it arrives.'
  if (t.mode !== 'gift') {
    if (!t.work) problems.work = 'Describe what gets made and who does what.'
    if (!t.rights) problems.rights = 'Say where the work can be used, and for how long.'
    if (!Number.isInteger(t.revisions) || t.revisions < 0 || t.revisions > 10) problems.revisions = 'Choose 0 to 10 rounds.'
  }
  if (t.mode === 'unpaid' && !t.credit) problems.credit = 'Unpaid work needs a credit.'
  if (!t.due) problems.due = 'Pick a date.'
  else if (t.due < indiaToday()) problems.due = 'Pick today or later.'
  else if (notBefore && t.due < notBefore) problems.due = `Pick a date on or after applications close, ${day(notBefore)}.`
  for (const [field, max] of Object.entries(limits) as [keyof typeof limits, number][]) {
    if (t[field].length > max) problems[field] = `Keep this under ${max} characters.`
  }
  return problems
}

export function changedTerms(before: Terms | undefined, after: Terms): (keyof Terms)[] {
  if (!before) return []
  return (Object.keys(after) as (keyof Terms)[]).filter(key => before[key] !== after[key])
}
