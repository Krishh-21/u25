import type { SocialBadge, SocialConnection, SocialIdentity, SocialOptions, SocialPending, SocialProvider } from '../../../shared/contracts.ts'
import { count, day, indiaToday } from './format.ts'

export const providerNames: Record<SocialProvider, string> = { instagram: 'Instagram', youtube: 'YouTube' }
export const providers = Object.keys(providerNames) as SocialProvider[]

/** Links the YouTube terms ask us to show wherever access is requested or explained. */
export const googleLinks = {
  terms: 'https://www.youtube.com/t/terms',
  privacy: 'https://policies.google.com/privacy',
  permissions: 'https://myaccount.google.com/permissions',
  data: 'https://developers.google.com/terms/api-services-user-data-policy',
} as const

/** Instagram’s own pages, which look like usernames in a link. The service has the final say. */
const notNames = new Set(['p', 'reel', 'reels', 'share', 'stories', 'explore', 'accounts', 'direct', 'tv', 'oauth', 'about', 'legal', 'developer'])
const instagramHosts = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com'])

function strict(url: string | null | undefined) {
  if (!url || !URL.canParse(url)) return undefined
  const parsed = new URL(url)
  return parsed.protocol === 'https:' && !parsed.port && !parsed.username && !parsed.password ? parsed : undefined
}

/** Reads a username however it was typed or pasted. Returns it without the @, or null. */
export function instagramName(typed: string) {
  let name = typed.trim()
  if (/^(www\.|m\.)?instagram\.com\//i.test(name)) name = 'https://' + name
  if (name.includes('/')) {
    const url = strict(name)
    if (!url || !instagramHosts.has(url.hostname)) return null
    name = url.pathname.split('/')[1]
    if (notNames.has(name.toLowerCase())) return null
  }
  name = name.replace(/^@/, '').toLowerCase()
  return /^(?!\.)(?!.*\.\.)[a-z0-9._]{1,30}(?<!\.)$/.test(name) ? name : null
}

const signIn: Record<SocialProvider, [host: string, path: string]> = {
  instagram: ['www.instagram.com', '/oauth/authorize'], youtube: ['accounts.google.com', '/o/oauth2/v2/auth'],
}
/** Only the chosen platform’s own sign-in page may open. */
export function authorizeUrl(provider: SocialProvider, address: string | undefined) {
  const url = strict(address)
  const [host, path] = signIn[provider]
  return url?.hostname === host && url.pathname === path ? url.href : undefined
}

const accountHosts: Record<SocialProvider, Set<string>> = {
  instagram: instagramHosts, youtube: new Set(['youtube.com', 'www.youtube.com']),
}
export function accountUrl(provider: SocialProvider, address: string | null | undefined) {
  const url = strict(address)
  return url && accountHosts[provider].has(url.hostname) ? url.href : undefined
}
/** Where the message goes. Instagram’s own short links count. */
export function inboxUrl(address: string | null | undefined) {
  const url = strict(address)
  return url && (url.hostname === 'ig.me' || instagramHosts.has(url.hostname)) ? url.href : undefined
}

const people: Record<SocialProvider, string> = { instagram: 'follower', youtube: 'subscriber' }
/** What the platform reported at the time of the check. Empty when it reported nothing. */
export function audience({ provider, audience: n }: Pick<SocialIdentity, 'provider' | 'audience'>) {
  return n === undefined ? '' : count(n, people[provider]).replace(String(n), new Intl.NumberFormat('en-IN').format(n))
}

const problems: Record<string, string> = {
  SOCIAL_EXPIRED: 'That check ran out of time. Start a new one.',
  SOCIAL_CONFLICT: 'That account is already connected, here or to another member. Disconnect it there first, or choose a different one.',
  SOCIAL_UNAVAILABLE: 'The platform isn’t answering right now. Nothing was connected. Try again in a few minutes.',
  DM_WAITING: 'We haven’t seen your message yet. It can take a minute to arrive.',
}
export const explain = ({ code = '', message }: { code?: string, message: string }) => Object.hasOwn(problems, code) ? problems[code] : message

const results = ['review', 'cancelled', 'expired', 'empty', 'conflict', 'unavailable'] as const
export type Result = (typeof results)[number]
/** Reads what a provider’s return says. It only ever picks a message, never proves anything. */
export const returned = (search: string): Result | null =>
  results.find(r => r === new URLSearchParams(search).get('result')) ?? null

/** Made-up accounts belong only where everything is practice. One that has run out goes on time, whatever the service last said. */
export const shownBadges = (badges: SocialBadge[] | undefined, practice: boolean, now = Date.now()) =>
  (badges ?? []).filter(b => (practice || !b.practice) && !(Date.parse(b.expiresAt) <= now))

/** Whether showing this link makes the service check it again first. Instagram login leaves nothing behind to check with. */
export const rechecked = (c: SocialConnection) => !c.practice && c.method !== 'instagram'

export const checkedOn = (at: string) => day(indiaToday(Date.parse(at)))

export const offers = (social: SocialOptions | undefined, provider: SocialProvider) =>
  !!social && (provider === 'youtube' ? social.youtube : social.instagram || !!social.dm)
/** Whether there is a platform left that this member could still connect. */
export const canConnect = (social: SocialOptions | undefined, connections: SocialConnection[] = []) =>
  providers.some(p => offers(social, p) && !connections.some(c => c.provider === p))

export type Step = '' | 'instagram' | 'dm' | 'code' | 'youtube' | 'choose' | 'review'
const steps: Step[] = ['instagram', 'dm', 'code', 'youtube', 'choose', 'review']
export const stepOf = (search: string): Step => steps.find(s => s === new URLSearchParams(search).get('via')) ?? ''
/** Names a screen and nothing else. Codes, accounts and attempts never go in an address. */
export const stepPath = (step: Step) => step ? `/connect?via=${step}` : '/connect'
/** The screen an unfinished check belongs on. */
export const stepFor = (pending: SocialPending): Step => pending.kind === 'dm' ? 'code' : pending.choices.length > 1 ? 'choose' : 'review'
export const providerOf = (pending: SocialPending): SocialProvider =>
  pending.kind === 'review' && pending.method === 'youtube' ? 'youtube' : 'instagram'
