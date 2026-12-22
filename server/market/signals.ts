import type { Signal } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { indiaToday } from '../terms.ts'

const day = 86_400_000
/** Enough kept promises, with more than one person, for a habit to mean something. */
const least = 3
const share = 0.8

type Row = {
  sender: string
  recipient: string
  stage: string
  maker: string
  mode: string
  minor: number
  due: string
  proposed: string
  answered: string | null
  withdrawn: string | null
  submitted: string | null
  completed: string | null
  paid: string | null
}
type Tally = { kept: number; total: number; people: Set<string> }

/**
 * Good habits only. A member who misses the bar simply has no signal: nothing here says a signal is missing,
 * how close anyone came, or that something went wrong.
 */
export function signals(store: Store): Map<string, Signal[]> {
  const when = (action: string, extra = '') =>
    `(SELECT min(at) FROM events WHERE collab=c.id AND action='${action}' ${extra})`
  const rows = store.all<Row>(`SELECT c.sender,c.recipient,c.stage,
    json_extract(c.payload,'$.makerId') maker,json_extract(c.payload,'$.terms.mode') mode,
    json_extract(c.payload,'$.terms.minor') minor,json_extract(c.payload,'$.terms.due') due,
    (SELECT at FROM events WHERE collab=c.id AND version=1) proposed,
    (SELECT min(at) FROM events WHERE collab=c.id AND actor=c.recipient) answered,
    ${when('withdraw')} withdrawn,${when('submit')} submitted,${when('complete')} completed,
    ${when('cash-received')} paid
    FROM collabs c WHERE NOT EXISTS (SELECT 1 FROM operator_closures o WHERE o.collab=c.id)`)
  const tallies = new Map<string, Tally>()
  const together = new Map<string, number>()
  const count = (person: string, signal: Signal, partner: string, kept: boolean) => {
    const key = signal + ' ' + person
    const tally = tallies.get(key) ?? { kept: 0, total: 0, people: new Set<string>() }
    tally.total++
    if (kept) {
      tally.kept++
      tally.people.add(partner)
    }
    tallies.set(key, tally)
  }
  const within = (from: string, to: string | null, days: number) =>
    to !== null && Date.parse(to) - Date.parse(from) <= days * day
  const past = (from: string, days: number) => Date.now() - Date.parse(from) > days * day

  for (const row of rows) {
    const { sender, recipient, maker } = row
    const payer = maker === sender ? recipient : sender
    if (row.answered || (past(row.proposed, 1) && !within(row.proposed, row.withdrawn, 1)))
      count(recipient, 'replies', sender, within(row.proposed, row.answered, 1))
    if (row.mode !== 'gift') {
      const late = row.stage === 'active' && row.due < indiaToday()
      if (row.submitted) count(maker, 'on-time', payer, indiaToday(Date.parse(row.submitted)) <= row.due)
      else if (late) count(maker, 'on-time', payer, false)
    }
    if (row.minor > 0 && row.completed && (row.paid || past(row.completed, 14)))
      count(payer, 'pays', maker, within(row.completed, row.paid, 14))
    if (row.stage === 'completed') {
      const pair = [sender, recipient].sort().join(' ')
      together.set(pair, (together.get(pair) ?? 0) + 1)
    }
  }

  const found = new Map<string, Signal[]>()
  const give = (person: string, signal: Signal) => found.set(person, [...(found.get(person) ?? []), signal])
  for (const signal of ['replies', 'on-time', 'pays'] as const)
    for (const [key, { kept, total, people }] of tallies) {
      const [name, person] = key.split(' ')
      if (name === signal && kept >= least && kept / total >= share && people.size > 1) give(person, signal)
    }
  const again = new Set([...together].filter(([, n]) => n > 1).flatMap(([pair]) => pair.split(' ')))
  for (const person of again) give(person, 'again')
  return found
}

const cache = new WeakMap<Store, { key: string; value: Map<string, Signal[]> }>()
/** The same answer serves every visitor until a record changes or the hour turns. */
export function currentSignals(store: Store) {
  const key = JSON.stringify([store.revision(), Math.floor(Date.now() / 3_600_000)])
  const known = cache.get(store)
  if (known?.key === key) return known.value
  const value = signals(store)
  cache.set(store, { key, value })
  return value
}
