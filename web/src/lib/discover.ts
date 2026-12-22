import { currencies } from '../../../shared/contracts.ts'
import type { Brief, Currency, Mode, Profile, ProfileFields, Role, Snapshot } from '../../../shared/contracts.ts'
import { hasCash, hasPerk, indiaToday } from './format.ts'

export const crafts = [
  'Fashion', 'Film', 'Photography', 'Music', 'Audio', 'Beauty', 'Food', 'Dance', 'Illustration', 'Art', 'Design', 'Travel', 'Lifestyle', 'Writing',
  'Comedy', 'Fitness', 'Gaming',
]
export const languages = [
  'English', 'Hindi', 'Bengali', 'Marathi', 'Telugu', 'Tamil', 'Gujarati', 'Urdu', 'Kannada', 'Malayalam', 'Odia', 'Punjabi', 'Assamese', 'Konkani',
]
export const formats = [
  'Reels', 'Short films', 'YouTube', 'Photo shoots', 'Photo essays', 'UGC', 'Editing', 'Lookbooks', 'Prints', 'Live sets', 'Podcasts', 'Performance',
]

type Match = { q: string, category: string, language: string, remote: boolean }
const shared = (f: URLSearchParams): Match => ({
  q: f.get('q') ?? '', category: f.get('category') ?? '', language: f.get('language') ?? '', remote: f.get('remote') === '1',
})
const says = (text: (string | string[])[], q: string) => {
  const hay = text.flat().join(' ').toLowerCase()
  return q.toLowerCase().split(/\s+/).every(word => hay.includes(word))
}

/** Reads a typed amount such as 5,000. Zero, blank or anything unclear means no limit. */
export function amount(typed: string) {
  const plain = typed.replace(/[,\s]/g, '')
  const value = /^\d+\.?\d*$/.test(plain) ? Number(plain) : 0
  return value > 0 ? value : null
}
export const feeCurrency = (f: URLSearchParams): Currency => currencies.find(c => c === f.get('currency')) ?? 'INR'

export function filterProfiles(profiles: Profile[], role: Role, filters: URLSearchParams, blocked: string[]) {
  const { q, category, language, remote } = shared(filters)
  const city = filters.get('city')
  const deal = filters.get('deal') as Mode | null
  const open = filters.get('open') === '1'
  const most = role === 'creator' ? amount(filters.get('maxfee') ?? '') : null
  const currency = feeCurrency(filters)
  return profiles.filter(p => p.role === role && p.published && !blocked.includes(p.id)
    && (!category || p.categories.includes(category))
    && (!language || p.languages.includes(language))
    && (!city || p.city === city)
    && (!remote || p.remote)
    && (!open || p.available)
    && (!deal || p.accepts.includes(deal))
    && (most === null || (p.startingFee > 0 && p.currency === currency && p.startingFee <= most))
    && says([p.name, p.headline, p.city, p.country, p.bio, p.categories, p.languages, p.formats, p.portfolio.map(w => w.title)], q))
}

export const isOpen = (b: Brief) => b.open && b.deadline >= indiaToday()

export function filterBriefs(briefs: Brief[], filters: URLSearchParams, profiles: Profile[], blocked: string[]) {
  const { q, category, language, remote } = shared(filters)
  const reward = filters.get('reward')
  const from = filters.get('from')
  const least = amount(filters.get('minfee') ?? '')
  const currency = feeCurrency(filters)
  const byId = new Map(profiles.map(p => [p.id, p]))
  return briefs.filter(b => {
    const owner = byId.get(b.ownerId)
    const { mode, fee } = b.terms
    return isOpen(b) && !blocked.includes(b.ownerId)
      && (!category || b.category === category)
      && (!language || b.languages.includes(language))
      && (!remote || b.remote)
      && (!from || owner?.role === from)
      && (!reward || (reward === 'cash' ? hasCash(mode) : reward === 'perk' ? hasPerk(mode) : mode === reward))
      && (least === null || (hasCash(mode) && b.terms.currency === currency && fee >= least))
      && says([b.title, b.description, b.category, b.location, b.languages, owner?.name ?? ''], q)
  })
}

/** Distinct values that are actually in use, for filter menus. */
export const options = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))

export function profileProblems(p: ProfileFields) {
  return [
    p.name.trim().length < 2 && 'your name',
    p.headline.trim().length < 2 && 'a one-line introduction',
    !p.city.trim() && !p.remote && 'a city, or remote',
    !p.country.trim() && 'a country',
    !p.categories.length && 'at least one craft',
    !p.accepts.length && 'at least one kind of offer',
  ].filter((x): x is string => !!x)
}

export function pickFields(p: ProfileFields): ProfileFields {
  const {
    name, headline, city, country, remote, bio, avatar, categories, languages, formats, accepts, available, published, links, portfolio,
    startingFee, currency,
  } = p
  return {
    name, headline, city, country, remote, bio, avatar, categories, languages, formats, accepts, available, published, links, portfolio,
    startingFee, currency,
  }
}

export const findProfile = (data: Snapshot, id: string) => data.profiles.find(p => p.id === id)
