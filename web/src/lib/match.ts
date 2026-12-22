import type { Brief, Profile } from '../../../shared/contracts.ts'
import { hasCash, modeNames, money } from './format.ts'

export type Match = { p: Profile, reasons: string[] }

/** Why someone suits a brief, in plain facts from their own profile. Nothing is scored for the reader or held against anyone. */
export function reasons(b: Brief, p: Profile): string[] {
  const speaks = p.languages.filter(l => b.languages.includes(l))
  const near = !!p.city && b.location.toLowerCase().includes(p.city.toLowerCase())
  const { mode, fee, currency } = b.terms
  return [
    p.categories.includes(b.category) && `Works in ${b.category.toLowerCase()}`,
    speaks.length > 0 && `Speaks ${speaks.join(' and ')}`,
    near ? `Based in ${p.city}` : b.remote && p.remote && 'Works remotely',
    hasCash(mode) && p.startingFee > 0 && p.currency === currency && p.startingFee <= fee && `Starts at ${money(p.startingFee, currency)}, within your fee`,
    p.accepts.includes(mode) && `Open to ${modeNames[mode].toLowerCase()} offers`,
    !!p.signals?.includes('on-time') && 'Delivers on time',
  ].filter((x): x is string => !!x)
}

/** Creators in the craft who can be asked now, best fit first. */
export function matches(b: Brief, profiles: Profile[], skip: ReadonlySet<string>, most = 6): Match[] {
  return profiles
    .filter(p => p.role === 'creator' && p.published && p.available && p.id !== b.ownerId && !skip.has(p.id)
      && p.categories.includes(b.category) && p.accepts.includes(b.terms.mode))
    .map(p => ({ p, reasons: reasons(b, p) }))
    .sort((a, z) => z.reasons.length - a.reasons.length || z.p.completed - a.p.completed || a.p.name.localeCompare(z.p.name))
    .slice(0, most)
}
