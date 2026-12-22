import type { Currency, Mode, Terms } from '../../../shared/contracts.ts'

export const modeNames: Record<Mode, string> = {
  paid: 'Paid', perks: 'Perks', mixed: 'Paid + perks', unpaid: 'Unpaid', gift: 'Gift',
}
export const modeNotes: Record<Mode, string> = {
  paid: 'Cash for the work',
  perks: 'Products, access or services for the work',
  mixed: 'Some cash, some perks',
  unpaid: 'Peer or pro bono work, with credit',
  gift: 'Nothing owed in return',
}
export const hasCash = (mode: Mode) => mode === 'paid' || mode === 'mixed'
export const hasPerk = (mode: Mode) => mode === 'perks' || mode === 'mixed' || mode === 'gift'

export function money(amount: number, currency: Currency) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency, minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2,
  }).format(amount)
}

export function reward({ mode, fee, currency }: Terms) {
  if (mode === 'paid') return money(fee, currency)
  if (mode === 'mixed') return money(fee, currency) + ' + perks'
  return modeNames[mode]
}

/** A calendar date, with no timezone shift. */
export function day(date: string) {
  const parsed = new Date(date.slice(0, 10) + 'T00:00:00Z')
  if (Number.isNaN(parsed.getTime())) return date
  return parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function moment(at: string) {
  return new Date(at).toLocaleString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata',
  }) + ' IST'
}

export function ago(at: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(at)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} hr ago`
  const days = Math.floor(minutes / (24 * 60))
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`
  return day(indiaToday(Date.parse(at)))
}

export function indiaToday(at = Date.now()) {
  return new Date(at + 330 * 60_000).toISOString().slice(0, 10)
}

/** Only follow a same-site path after sign-in. */
export function safeNext(next: string | null | undefined, fallback = '/workspace') {
  return next && /^\/(?![/\\])/.test(next) ? next : fallback
}
export const withNext = (path: string, next: string | null | undefined) =>
  next ? `${path}?next=${encodeURIComponent(next)}` : path

export function safeUrl(url: string | undefined) {
  if (!url) return undefined
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' ? parsed.href : undefined
  } catch {
    return undefined
  }
}
export function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

export const first = (name: string) => name.trim().split(/\s+/)[0]
export const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`
export const place = (p: { city: string, country: string, remote: boolean }) =>
  [p.city || (p.remote ? '' : p.country), p.remote ? 'Remote' : ''].filter(Boolean).join(' / ')

export const emailProblem = (email: string) =>
  /^\S+@\S+\.\S+$/.test(email.trim()) ? undefined : 'Add a valid email, like you@example.com.'

/** New passwords only. Login still accepts whatever a member already has. */
export function passwordProblem(password: string, released: boolean) {
  const least = released ? 15 : 10
  if (password.length < least) return `Use at least ${least} characters.`
  return password.length > 128 ? 'Use at most 128 characters.' : undefined
}

/** Reads a recovery code however it was typed or pasted. Returns eight hyphenated groups, or null. */
export function recoveryCode(typed: string) {
  const plain = typed.replace(/[\s\p{Pd}]/gu, '').toUpperCase()
  return /^[0-9A-F]{32}$/.test(plain) ? plain.match(/.{4}/g)!.join('-') : null
}
