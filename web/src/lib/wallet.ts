import type { Collab, Currency } from '../../../shared/contracts.ts'
import { feeOver, finalOutcome } from './checkout.ts'
import { perspective } from './collab.ts'
import { hasCash, hasPerk } from './format.ts'

export type EntryState = 'confirmed' | 'waiting' | 'ahead' | 'returned'
export type Entry = {
  key: string
  c: Collab
  incoming: boolean
  otherId: string
  state: EntryState
  /** Major units, or null for a perk. */
  fee: number | null
  /** When it was confirmed, or the project’s due date until then. */
  at: string
  /** Paid in a provider’s test mode, so no real money moved. */
  test: boolean
}

/** Everything one member has agreed to give or receive. It records what members confirmed and never a balance. */
export function ledger(collabs: Collab[], meId: string): Entry[] {
  const entries = collabs.flatMap((c): Entry[] => {
    if (!c.history.some(h => h.action === 'accept')) return []
    const { isMaker, otherId } = perspective(c, meId)
    const line = (kind: 'cash' | 'perk', got: boolean): Entry[] => {
      const over = kind === 'cash' && feeOver(c.payment)
      if (!got && !over && c.stage === 'cancelled') return []
      const confirmed = c.history.findLast(h => h.action === `${kind}-received`)?.at
      return [{
        key: `${c.id}:${kind}`, c, incoming: isMaker, otherId,
        state: over ? 'returned' : got ? 'confirmed' : c.stage === 'completed' ? 'waiting' : 'ahead',
        fee: kind === 'cash' ? c.terms.fee : null,
        at: over ? c.payment!.updatedAt : got && confirmed ? confirmed : c.terms.due,
        test: kind === 'cash' && c.payment?.mode === 'test',
      }]
    }
    return [
      ...(hasCash(c.terms.mode) ? line('cash', c.cashReceived) : []),
      ...(hasPerk(c.terms.mode) ? line('perk', c.perkReceived) : []),
    ]
  })
  return entries.sort((a, b) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key))
}

/** Adds in the smallest unit, so paise never drift. Currencies are never mixed, and test payments never count. */
export function totals(entries: Entry[], state: EntryState): [Currency, number][] {
  const sums = new Map<Currency, number>()
  for (const { c, fee, state: at, test } of entries) {
    if (fee === null || test || at !== state) continue
    sums.set(c.terms.currency, (sums.get(c.terms.currency) ?? 0) + Math.round(fee * 100))
  }
  return [...sums].map(([currency, minor]) => [currency, minor / 100])
}

export function stateText({ state, incoming, fee, c }: Entry) {
  if (state === 'returned') return finalOutcome(c.payment) ? 'Closed after a refund or dispute' : 'Refunded'
  if (state === 'confirmed') return incoming ? 'You confirmed it arrived' : 'They confirmed it arrived'
  if (state === 'waiting') return incoming ? 'Work done, not confirmed yet' : fee === null ? 'Work done, they haven’t confirmed it' : 'Work done, payment not confirmed'
  return 'Agreed, work in progress'
}

/** A cell that starts like a formula would run in a spreadsheet, and titles are written by other people. */
const cell = (value: string | number) => {
  const text = typeof value === 'number' ? String(value) : /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return `"${text.replaceAll('"', '""')}"`
}
export function statement(entries: Entry[], nameFor: (id: string) => string) {
  const rows = entries.map(e => [
    e.at.slice(0, 10), e.incoming ? 'In' : 'Out', nameFor(e.otherId), e.c.title, e.fee ?? '', e.fee === null ? '' : e.c.terms.currency,
    e.fee === null ? e.c.terms.perk : '', stateText(e) + (e.test ? ' (test payment)' : ''),
  ])
  return '\uFEFF' + [['Date', 'Direction', 'With', 'Project', 'Fee', 'Currency', 'Perk', 'Status'], ...rows].map(r => r.map(cell).join(',')).join('\r\n')
}
