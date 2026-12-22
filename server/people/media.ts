import sharp from 'sharp'
import type { Request } from 'express'
import type { Store } from '../db/store.ts'
import { identifier, now } from '../db/store.ts'
import { check, missing, Problem } from '../errors.ts'
import { person } from './profiles.ts'
import { mayViewDraft } from '../market/drafts.ts'

const formats = ['jpeg', 'png', 'webp']
export async function normalizeImage(req: Request) {
  const type = req.get('content-type')?.split(';')[0].toLowerCase() ?? ''
  check(
    formats.some((format) => type === 'image/' + format),
    'Choose a JPEG, PNG or WebP image.',
    415,
    'FORMAT',
  )
  check(Buffer.isBuffer(req.body) && req.body.length, 'Choose an image to upload.')
  try {
    const image = sharp(req.body, { limitInputPixels: 32_000_000, failOn: 'error' })
    const meta = await image.metadata()
    check(
      type === 'image/' + meta.format && (meta.pages ?? 1) === 1,
      'Upload a still image in its original format.',
    )
    return await image
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer()
  } catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem(400, 'INVALID', 'Choose a valid still image under 32 megapixels.')
  }
}

const kept = new Map<string, Promise<Buffer>>()
/** A copy for phones and thumbnails. Made once per photo, which never changes, after the caller has checked access. */
export function smallImage(id: string, image: Buffer) {
  const ready =
    kept.get(id) ??
    sharp(image)
      .resize(720, 720, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 74 })
      .toBuffer()
      .catch(() => image)
  kept.delete(id)
  kept.set(id, ready)
  if (kept.size > 200) kept.delete(kept.keys().next().value!)
  return ready
}

export function putImage(store: Store, owner: string, image: Buffer) {
  const total = store.one<{ total: number }>(
    'SELECT COALESCE(SUM(length(image)),0) total FROM media WHERE owner=?',
    owner,
  )!
  check(
    total.total + image.length <= 100 * 1024 * 1024,
    'Your account has reached its photo storage limit.',
    413,
    'QUOTA',
  )
  const id = identifier('img')
  store.run('INSERT INTO media VALUES(?,?,?,?)', id, owner, image, now())
  return { url: '/api/v1/media/' + id }
}

export function fetchImage(store: Store, id: string, requester?: string) {
  const row = store.one<{ owner: string }>('SELECT owner FROM media WHERE id=?', id)
  missing(row, 'Photo')
  if (row.owner !== requester) {
    const owner = person(store, row.owner)
    const url = '/api/v1/media/' + id
    const used =
      owner.published &&
      (owner.avatar === url ||
        owner.portfolio.some((work) => work.image === url) ||
        store.one("SELECT id FROM briefs WHERE owner=? AND json_extract(body,'$.image')=?", owner.id, url))
    missing(used || mayViewDraft(store, requester, url), 'Photo')
  }
  const result = store.one<{ image: Uint8Array }>('SELECT image FROM media WHERE id=?', id)!
  return Buffer.from(result.image)
}
