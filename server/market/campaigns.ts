import { z } from 'zod'
import { currencies } from '../../shared/contracts.ts'
import type { Campaign, Currency } from '../../shared/contracts.ts'
import { identifier, now } from '../db/store.ts'
import type { Store } from '../db/store.ts'
import { check, missing } from '../errors.ts'
import { oid, person } from '../people/profiles.ts'
import { amountSchema, minorUnits } from '../terms.ts'
import { getRecord } from './history.ts'

const ids = z.array(oid).max(200)
const draft = z.strictObject({
  name: z.string().trim().min(2).max(80),
  currency: z.enum(currencies),
  budget: amountSchema,
  briefIds: ids,
  collabIds: ids,
})
type Row = { id: string; name: string; currency: Currency; minor: number; created_at: string }

function owned(store: Store, owner: string, id: string) {
  missing(store.one('SELECT 1 FROM campaigns WHERE id=? AND owner=?', id, owner), 'Campaign')
}

/** A brief or project sits in one campaign. Putting it in another moves it, so no fee is counted twice. */
function fill(store: Store, owner: string, id: string, input: z.infer<typeof draft>) {
  store.run('DELETE FROM campaign_items WHERE campaign=?', id)
  const put = (target: string, kind: 'brief' | 'collab') =>
    store.run(
      `INSERT INTO campaign_items(target,campaign,kind) VALUES(?,?,?)
      ON CONFLICT(target) DO UPDATE SET campaign=excluded.campaign`,
      target,
      id,
      kind,
    )
  for (const target of new Set(input.briefIds)) {
    missing(store.one('SELECT 1 FROM briefs WHERE id=? AND owner=?', target, owner), 'Brief')
    put(target, 'brief')
  }
  for (const target of new Set(input.collabIds)) {
    check(getRecord(store, target, owner).makerId !== owner, 'Choose projects you are paying for.')
    put(target, 'collab')
  }
}

export function createCampaign(store: Store, owner: string, value: unknown) {
  const input = draft.parse(value)
  check(person(store, owner).role === 'brand', 'Campaigns are for brand accounts.', 403, 'FORBIDDEN')
  const total = store.one<{ n: number }>('SELECT count(*) n FROM campaigns WHERE owner=?', owner)!.n
  check(total < 50, 'You have reached the limit of 50 campaigns.', 409, 'LIMIT')
  const id = identifier('cp')
  store.run(
    'INSERT INTO campaigns VALUES(?,?,?,?,?,?)',
    id,
    owner,
    input.name,
    input.currency,
    minorUnits(input.budget),
    now(),
  )
  fill(store, owner, id, input)
  return id
}

export function updateCampaign(store: Store, owner: string, id: string, value: unknown) {
  const input = draft.parse(value)
  owned(store, owner, id)
  store.run(
    'UPDATE campaigns SET name=?,currency=?,minor=? WHERE id=?',
    input.name,
    input.currency,
    minorUnits(input.budget),
    id,
  )
  fill(store, owner, id, input)
}

/** Removes the grouping only. Briefs, offers and records stay as they are. */
export function deleteCampaign(store: Store, owner: string, id: string) {
  owned(store, owner, id)
  store.run('DELETE FROM campaigns WHERE id=?', id)
}

export function listCampaigns(store: Store, owner: string): Campaign[] {
  const items = Map.groupBy(
    store.all<{ target: string; campaign: string; kind: string }>(
      'SELECT i.* FROM campaign_items i JOIN campaigns c ON c.id=i.campaign WHERE c.owner=? ORDER BY i.rowid',
      owner,
    ),
    (item) => item.campaign,
  )
  return store
    .all<Row>('SELECT * FROM campaigns WHERE owner=? ORDER BY created_at DESC,rowid DESC', owner)
    .map(({ minor, created_at, id, name, currency }) => {
      const mine = items.get(id) ?? []
      const of = (kind: string) => mine.filter((item) => item.kind === kind).map((item) => item.target)
      return {
        id,
        name,
        currency,
        budget: minor / 100,
        createdAt: created_at,
        briefIds: of('brief'),
        collabIds: of('collab'),
      }
    })
}
