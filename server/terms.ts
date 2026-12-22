import { z } from 'zod'
import { currencies, modes } from '../shared/contracts.ts'
import type { Terms } from '../shared/contracts.ts'

export function minorUnits(fee: number) {
  return Math.round(fee * 100)
}

export const amountSchema = z
  .number()
  .min(0)
  .max(99_999_999.99)
  .refine((n) => minorUnits(n) / 100 === n, 'Use up to two decimals for cash amounts.')

export const termsSchema = z
  .strictObject({
    mode: z.enum(modes),
    currency: z.enum(currencies),
    fee: amountSchema,
    perk: z.string().trim().max(500),
    payment: z.string().trim().max(300),
    work: z.string().trim().max(1200),
    rights: z.string().trim().max(500),
    credit: z.string().trim().max(300),
    due: z.iso.date(),
    revisions: z.number().int().min(0).max(10),
    posting: z.boolean(),
  })
  .superRefine((t, ctx) => {
    const cash = t.mode === 'paid' || t.mode === 'mixed'
    const perk = t.mode === 'perks' || t.mode === 'mixed' || t.mode === 'gift'
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message })
    if (cash ? !t.fee || !t.payment : t.fee || t.payment) {
      issue(cash ? 'Add a fee and when it will be paid.' : 'This offer cannot include cash or payment terms.')
    }
    if (perk !== Boolean(t.perk))
      issue(perk ? 'Describe the perk and how it will arrive.' : 'Remove the perk or change the offer type.')
    if (t.mode === 'gift') {
      if (t.work || t.posting || t.rights || t.credit || t.revisions)
        issue('A gift cannot require work, posting, credit, revisions or rights.')
    } else if (!t.work || !t.rights || (t.mode === 'unpaid' && !t.credit)) {
      issue('Describe the work, usage rights and any unpaid credit.')
    }
  })

export function validateTerms(value: unknown): Terms {
  return termsSchema.parse(value)
}

export function packTerms(terms: Terms) {
  const { fee, ...rest } = terms
  return { ...rest, minor: minorUnits(fee) }
}

export function unpackTerms({ minor, ...rest }: ReturnType<typeof packTerms>): Terms {
  return { ...rest, fee: minor / 100 }
}

export function indiaToday(at = Date.now()) {
  return new Date(at + 330 * 60_000).toISOString().slice(0, 10)
}
