import { createHash } from 'node:crypto'
import { z } from 'zod'
import { currencies, modes } from '../../shared/contracts.ts'
import type { Profile, ProfileFields, Role } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { identifier, now } from '../db/store.ts'
import { amountSchema, minorUnits } from '../terms.ts'
import { check, conflict, missing } from '../errors.ts'

export const oid = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
export const category = z.string().trim().min(1).max(40)
export const languages = z.array(category).max(12)
export const displayName = z.string().trim().min(2).max(60)
export const webLink = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    if (!/^https:\/\//i.test(value) || /[\s\\]/.test(value)) return false
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password && Boolean(url.hostname)
    } catch {
      return false
    }
  }, 'Use a valid HTTPS link without spaces or login details.')
export const imagePath = z.string().regex(/^(?:\/media\/[a-z]+\.webp|\/api\/v1\/media\/img_[a-f0-9-]+)?$/)
const work = z
  .strictObject({
    title: z.string().trim().min(1).max(90),
    role: z.string().trim().max(70),
    image: imagePath,
    url: z.union([z.literal(''), webLink]),
  })
  .refine((item) => item.image || item.url, 'Add an image or link for each work sample.')

const editableFields = z.strictObject({
  name: displayName,
  headline: z.string().trim().max(90),
  city: z.string().trim().max(70),
  country: z.string().trim().max(60),
  remote: z.boolean(),
  bio: z.string().trim().max(900),
  avatar: imagePath,
  categories: z.array(category).max(8),
  languages,
  formats: z.array(category).max(10),
  accepts: z.array(z.enum(modes)).max(modes.length),
  available: z.boolean(),
  published: z.boolean(),
  links: z.array(webLink).max(6),
  portfolio: z.array(work).max(12),
  startingFee: amountSchema,
  currency: z.enum(currencies),
})

export function blankProfile(name: string): ProfileFields {
  return {
    name,
    headline: '',
    city: '',
    country: 'India',
    remote: false,
    bio: '',
    avatar: '',
    categories: [],
    languages: [],
    formats: [],
    accepts: [...modes],
    available: true,
    published: false,
    links: [],
    portfolio: [],
    startingFee: 0,
    currency: 'INR',
  }
}

type Row = { id: string; role: Role; handle: string; demo: number; fields: string; count?: number }
function profile(row: Row): Profile {
  const { startingMinor, ...fields } = JSON.parse(row.fields) as ProfileFields & { startingMinor: number }
  return {
    ...fields,
    startingFee: startingMinor / 100,
    id: row.id,
    role: row.role,
    handle: row.handle,
    demo: Boolean(row.demo),
    completed: row.count ?? 0,
  }
}

function pack({ startingFee, ...fields }: ProfileFields) {
  return JSON.stringify({ ...fields, startingMinor: minorUnits(startingFee) })
}

export function listPeople(store: Store) {
  return store
    .all<Row>(
      `WITH counts AS (
    SELECT person, count(*) AS count FROM (
      SELECT sender AS person FROM collabs WHERE stage = 'completed'
      UNION ALL SELECT recipient FROM collabs WHERE stage = 'completed'
    ) GROUP BY person
  ) SELECT id,role,handle,demo,fields,counts.count FROM people LEFT JOIN counts ON counts.person=people.id
    ORDER BY people.rowid`,
    )
    .map(profile)
}

export function person(store: Store, id: string) {
  const row = store.one<Row>('SELECT id,role,handle,demo,fields FROM people WHERE id=?', id)
  missing(row, 'Profile')
  return profile(row)
}

const handleDigest = (handle: string) =>
  createHash('sha256')
    .update('featfolk-retired-handle-v1:' + handle.toLowerCase())
    .digest('hex')

/** Prevent old shared profile and work URLs from directing visitors to an unrelated person. */
export function retireHandle(store: Store, handle: string): void {
  store.run('INSERT INTO retired_handles(digest) VALUES(?)', handleDigest(handle))
}

function availableHandle(store: Store, handle: string): boolean {
  return !store.one(
    'SELECT 1 FROM people WHERE handle=? UNION ALL SELECT 1 FROM retired_handles WHERE digest=?',
    handle,
    handleDigest(handle),
  )
}

function newHandle(store: Store, name: string): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 44) || 'folk'
  let handle = base
  while (!availableHandle(store, handle)) handle = base + '-' + identifier('f').slice(2, 10)
  return handle
}

type Identity = { email: string; password: string } | { demoHandle: string }
export function createPerson(store: Store, role: Role, fields: ProfileFields, identity: Identity) {
  const demo = 'demoHandle' in identity
  const handle = demo ? identity.demoHandle : newHandle(store, fields.name)
  if (demo) check(availableHandle(store, handle), 'Choose another sample profile URL.')
  const id = demo ? 'sample_' + handle : identifier('p')
  store.run(
    `INSERT INTO people (id,email,password,handle,role,demo,fields,created_at)
    VALUES(?,?,?,?,?,?,?,?)`,
    id,
    demo ? null : identity.email,
    demo ? null : identity.password,
    handle,
    role,
    Number(demo),
    pack(fields),
    now(),
  )
  return id
}

export function checkImage(store: Store, owner: Profile, url: string) {
  if (!url) return
  if (
    owner.demo &&
    /^\/media\/(tara|kabir|mira|dev|kai|arjun|isha|anika|skate|gig|tote|citrus|skin|hills|rooftop|sunnies|train|flowers|vinyl|stage|pool|dosa|chaat|duet|leopard|river)\.webp$/.test(
      url,
    )
  )
    return
  const owned = store.one('SELECT id FROM media WHERE owner=? AND id=?', owner.id, url.split('/').pop()!)
  check(owned, 'Choose an image uploaded to your account.')
}

function onboardingChanges(owner: Profile, input: unknown) {
  if (owner.published) conflict('Your profile is already public. Open the profile editor to make changes.')
  const fields = editableFields.partial().parse(input)
  if (!fields.portfolio) return fields
  check(fields.portfolio.length === 1, 'Add one work sample during setup.')
  const [newPiece] = fields.portfolio
  if (
    owner.portfolio.some(
      (piece) =>
        piece.title === newPiece.title &&
        piece.role === newPiece.role &&
        piece.url === newPiece.url &&
        piece.image === newPiece.image,
    )
  ) {
    return { ...fields, portfolio: owner.portfolio }
  }
  if (owner.portfolio.length >= 12)
    conflict('Your portfolio is full. Edit your work samples before adding another.')
  return { ...fields, portfolio: [...fields.portfolio, ...owner.portfolio] }
}

export function editProfile(store: Store, id: string, input: unknown, mode: 'edit' | 'onboarding' = 'edit') {
  const owner = person(store, id)
  const changes =
    mode === 'onboarding' ? onboardingChanges(owner, input) : editableFields.partial().parse(input)
  const next = z.object(editableFields.shape).parse({ ...owner, ...changes })
  if (next.published) {
    check(next.headline.length >= 2, 'Add a headline to publish.')
    check(next.country && (next.city || next.remote), 'Enter your country and a city or choose remote.')
    check(next.categories.length && next.accepts.length, 'Choose a category and at least one type of offer.')
  }
  checkImage(store, owner, next.avatar)
  for (const sample of next.portfolio) checkImage(store, owner, sample.image)
  store.run('UPDATE people SET fields=? WHERE id=?', pack(next), id)
  if (owner.name !== next.name || owner.published !== next.published) return true
  if (!changes.links) return false
  const evidence = store.one<{ url: string }>(
    "SELECT url FROM profile_checks WHERE person=? AND status IN ('pending','approved')",
    id,
  )
  return Boolean(evidence && !next.links.includes(evidence.url))
}
