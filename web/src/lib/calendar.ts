import type { Collab } from '../../../shared/contracts.ts'

const utc = (date: string) => new Date(date + 'T00:00:00Z')
const iso = (date: Date) => date.toISOString().slice(0, 10)
export const addDays = (date: string, days: number) => {
  const next = utc(date)
  next.setUTCDate(next.getUTCDate() + days)
  return iso(next)
}
/** `month` is YYYY-MM. */
export function addMonths(month: string, by: number) {
  const next = utc(month + '-01')
  next.setUTCMonth(next.getUTCMonth() + by)
  return iso(next).slice(0, 7)
}
export const monthName = (month: string) =>
  utc(month + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const shortMonth = (date: string) => utc(date).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })
export const longDay = (date: string) =>
  utc(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** Whole weeks from Monday. Days outside the month are null. */
export function weeks(month: string): (string | null)[][] {
  const first = utc(month + '-01')
  const blanks = (first.getUTCDay() + 6) % 7
  const length = Number(addDays(addMonths(month, 1) + '-01', -1).slice(8))
  const cells = Array.from({ length: Math.ceil((blanks + length) / 7) * 7 }, (_, i) => {
    const day = i - blanks + 1
    return day > 0 && day <= length ? `${month}-${String(day).padStart(2, '0')}` : null
  })
  return Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7))
}

/** A booking is a project both people agreed to. An offer still being discussed isn’t one. */
export function bookings(collabs: Collab[]) {
  const agreed = collabs.filter(c => c.history.some(h => h.action === 'accept'))
  const open = (c: Collab) => c.stage === 'active' || c.stage === 'submitted'
  return {
    ahead: agreed.filter(open).sort((a, b) => a.terms.due.localeCompare(b.terms.due)),
    past: agreed.filter(c => !open(c)),
  }
}
export function schedule(ahead: Collab[], today: string) {
  const week = addDays(today, 7)
  const late = (c: Collab) => c.stage === 'active' && c.terms.due < today
  return {
    late: ahead.filter(late),
    soon: ahead.filter(c => !late(c) && c.terms.due <= week),
    later: ahead.filter(c => c.terms.due > week),
  }
}
