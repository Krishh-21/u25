import { z } from 'zod'
import type { Brief, BriefDraft } from '../../shared/contracts.ts'
import { identifier, now } from '../db/store.ts'
import type { Store } from '../db/store.ts'
import { check, missing } from '../errors.ts'
import { category, checkImage, imagePath, languages, person } from '../people/profiles.ts'
import { indiaToday, packTerms, termsSchema, unpackTerms } from '../terms.ts'

export const title = z.string().trim().min(3).max(100)
const draftSchema = z.strictObject({
  title,
  description: z.string().trim().min(10).max(1800),
  category,
  location: z.string().trim().max(70),
  remote: z.boolean(),
  languages,
  image: imagePath,
  deadline: z.iso.date(),
  terms: termsSchema,
})
type BriefRow = {
  id: string
  owner: string
  body: string
  created_at: string
  closed: number
  applicants: number
}
type StoredDraft = Omit<BriefDraft, 'terms'> & { terms: ReturnType<typeof packTerms> }
function toBrief(row: BriefRow): Brief {
  const body = JSON.parse(row.body) as StoredDraft
  return {
    ...body,
    terms: unpackTerms(body.terms),
    id: row.id,
    ownerId: row.owner,
    createdAt: row.created_at,
    open: !row.closed && body.deadline >= indiaToday(),
    applicants: row.applicants,
  }
}

export function listBriefs(store: Store) {
  return store
    .all<BriefRow>(
      `SELECT b.*,count(c.id) AS applicants FROM briefs b
    LEFT JOIN collabs c ON c.brief=b.id GROUP BY b.id ORDER BY b.created_at DESC, b.rowid DESC`,
    )
    .map(toBrief)
}

export function getBrief(store: Store, id: string) {
  const row = store.one<BriefRow>('SELECT *,0 applicants FROM briefs WHERE id=?', id)
  missing(row, 'Brief')
  return toBrief(row)
}

export function publishBrief(store: Store, ownerId: string, input: unknown) {
  const draft = draftSchema.parse(input)
  const owner = person(store, ownerId)
  check(owner.published, 'Publish your profile before sharing an opportunity.')
  check(draft.location || draft.remote, 'Add a location or choose remote.')
  check(draft.deadline >= indiaToday(), 'Applications must close today or later.')
  check(draft.deadline <= draft.terms.due, 'Applications must close before delivery.')
  checkImage(store, owner, draft.image)
  const id = identifier('b')
  store.run(
    'INSERT INTO briefs (id,owner,body,created_at) VALUES(?,?,?,?)',
    id,
    ownerId,
    JSON.stringify({ ...draft, terms: packTerms(draft.terms) }),
    now(),
  )
  return id
}

export function closeBrief(store: Store, ownerId: string, id: string) {
  const brief = getBrief(store, id)
  check(brief.ownerId === ownerId, 'Only the author can close this brief.', 403, 'FORBIDDEN')
  store.run('UPDATE briefs SET closed=1 WHERE id=?', id)
}
