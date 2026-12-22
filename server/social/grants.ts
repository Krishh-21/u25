import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { identifier, type Store } from '../db/store.ts'
import { check } from '../errors.ts'
import { conflictIf, day, queueRemoval } from './links.ts'
import type { Grant, SocialServices } from './types.ts'

/** No refresh token crosses the API boundary or enters a portable backup. */
function seal(key: Buffer, id: string, token: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(id))
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url')
}
type Sealed = { id: string; sealed: string }
function open(key: Buffer, row: Sealed) {
  const bytes = Buffer.from(row.sealed, 'base64url')
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
  decipher.setAAD(Buffer.from(row.id))
  decipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
}

type Work = Sealed & { subject: string | null; discard: number; due: number }
const retry = 15 * 60_000
export function checkGrantKey(sample: Sealed | undefined, { youtube, key }: SocialServices = {}) {
  if ((sample || youtube || key) && (!youtube || key?.length !== 32))
    throw new Error('Keep the YouTube settings and social key until all grants are removed.')
  if (sample) {
    try {
      open(key!, sample)
    } catch {
      throw new Error('Check the social key before opening this database.')
    }
  }
}

export function grantManager(store: Store, { youtube, key }: SocialServices) {
  checkGrantKey(store.one<Sealed>('SELECT id,sealed FROM social_grants LIMIT 1'), { youtube, key })

  // Reserve the complete set, including unselected channels, as non-reversible equality tags.
  // Google revocation applies to all grants from this account to the whole Cloud project.
  function reserve(grant: Grant, until: number) {
    check(
      youtube && key && grant.credential,
      'Reconnect through Google to check the channel.',
      503,
      'SOCIAL_UNAVAILABLE',
    )
    const id = identifier('grant')
    const sealed = seal(key, id, grant.credential)
    const channels = grant.accounts.map((account) =>
      createHmac('sha256', key)
        .update('channel/' + account.subject)
        .digest('base64url'),
    )
    return store.transaction(() => {
      store.run('INSERT INTO social_grants VALUES(?,?,?,?)', id, sealed, until, until + day)
      for (const channel of channels) {
        conflictIf(store.one('SELECT 1 FROM social_claims WHERE channel=?', channel))
        store.run('INSERT INTO social_claims VALUES(?,?)', channel, id)
      }
      return id
    })
  }

  // If a member disconnects during a read, the row is gone and the revocation remains due.
  async function service(row: Work) {
    if (!row.subject && row.discard <= Date.now()) {
      store.run('DELETE FROM social_grants WHERE id=?', row.id)
      return
    }
    try {
      const token = open(key!, row)
      if (row.subject) {
        const valid = await youtube!.valid(token, row.subject)
        if (valid) {
          store.run('UPDATE social_grants SET due=? WHERE id=? AND due=?', Date.now() + day, row.id, row.due)
          return
        }
        store.transaction(() => {
          store.run('DELETE FROM social_links WHERE grant_id=?', row.id)
          queueRemoval(store, row.id)
        })
      }
      // Never await within a transaction, including when retiring unused or revoked grants.
      await youtube!.revoke(token)
      store.run('DELETE FROM social_grants WHERE id=?', row.id)
    } catch {
      const fresh = store.one<{ linked: number }>(
        'SELECT EXISTS(SELECT 1 FROM social_links WHERE grant_id=?) linked',
        row.id,
      )
      if (
        row.subject &&
        !fresh?.linked &&
        store.one('SELECT 1 FROM social_grants WHERE id=? AND due=0', row.id)
      ) {
        // A disconnect can race a failed provider lookup. Keep the local erasure and retry promptly.
        store.run('UPDATE social_grants SET due=? WHERE id=?', Date.now() + 1000, row.id)
      } else {
        store.run('UPDATE social_grants SET due=? WHERE id=?', Date.now() + retry, row.id)
      }
    }
  }
  let current: Promise<void> | undefined
  function tick(): Promise<void> {
    if (!youtube) return Promise.resolve()
    if (!current) {
      const batch = store.all<Work>(
        `SELECT g.id,g.sealed,g.due,g.discard,l.subject FROM social_grants g
         LEFT JOIN social_links l ON l.grant_id=g.id WHERE g.due<=? ORDER BY g.due LIMIT 4`,
        Date.now(),
      )
      current = Promise.all(batch.map(service))
        .then(() => {})
        .finally(() => {
          current = undefined
        })
    }
    return current
  }
  async function confirm(id: string, subject: string) {
    const row = store.one<Sealed>(
      `SELECT id,sealed FROM social_grants g WHERE id=? AND
       (due>? OR EXISTS (SELECT 1 FROM social_links l WHERE l.grant_id=g.id AND expires>?))`,
      id,
      Date.now(),
      Date.now(),
    )
    if (!row || !youtube || !key) return false
    return youtube.valid(open(key, row), subject)
  }
  /** Figures for one of the member's own videos, read with the access they gave when connecting. */
  async function figures(person: string, video: string) {
    const row = store.one<Sealed & { subject: string }>(
      `SELECT g.id,g.sealed,l.subject FROM social_links l JOIN social_grants g ON g.id=l.grant_id
       WHERE l.person=? AND l.provider='youtube' AND l.expires>?`,
      person,
      Date.now(),
    )
    check(row && youtube && key, 'Connect your YouTube channel first.', 409, 'SOCIAL_CONFLICT')
    return youtube.figures(open(key, row), row.subject, video)
  }
  return { reserve, tick, confirm, figures }
}
