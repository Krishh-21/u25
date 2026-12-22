import { randomBytes } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { openStore } from '../server/db/store.ts'
import { seed } from '../server/sample/seed.ts'
import { attach, day, disconnect, expireLinks, forgetSocial, queueRemoval } from '../server/social/links.ts'
import { grantManager } from '../server/social/grants.ts'
import type { Candidate, YouTubeClient } from '../server/social/types.ts'

const stores: ReturnType<typeof openStore>[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const store of stores.splice(0)) store.close()
})
function setup() {
  const store = openStore(':memory:', true)
  stores.push(store)
  seed(store)
  const key = randomBytes(32)
  const valid = vi.fn<YouTubeClient['valid']>().mockResolvedValue(true)
  const revoke = vi.fn<YouTubeClient['revoke']>().mockResolvedValue(undefined)
  const figures = vi.fn<YouTubeClient['figures']>().mockResolvedValue({ views: 1200, likes: 90 })
  const youtube = { valid, revoke, figures, authorize: vi.fn(), exchange: vi.fn() }
  const manager = grantManager(store, { youtube, key })
  const channel: Candidate = {
    provider: 'youtube',
    label: 'Studio',
    url: 'https://www.youtube.com/channel/UC' + 'a'.repeat(22),
    subject: 'UC' + 'a'.repeat(22),
  }
  const grant = {
    accounts: [channel, { ...channel, subject: 'another-channel' }],
    credential: randomBytes(30).toString('hex'),
  }
  const start = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
  const advance = (ms: number) => clock.mockReturnValue(start + ms)
  const link = () => {
    const id = manager.reserve(grant, start + 600000)
    attach(store, 'sample_tara', 'youtube', channel, true, false, start, id)
    return id
  }
  return { store, manager, grant, valid, revoke, channel, key, youtube, link, advance, start }
}

it('encrypts temporary grants, protects all returned channels from overlapping grants, and drops a cancelled grant', async () => {
  const { manager, store, grant, revoke, youtube } = setup()
  const id = manager.reserve(grant, Date.now() + 600000)
  const records = JSON.stringify([
    store.all('SELECT * FROM social_grants'),
    store.all('SELECT * FROM social_claims'),
  ])
  expect(records).not.toContain(grant.credential)
  expect(records).not.toContain('another-channel')
  expect(() => manager.reserve({ ...grant, accounts: [grant.accounts[1]] }, Date.now() + 600000)).toThrow(
    /connection/,
  )
  expect(() => grantManager(store, {})).toThrow(/YouTube/)
  expect(() => grantManager(store, { youtube, key: randomBytes(32) })).toThrow(/key/i)
  await manager.tick()
  expect(revoke).not.toHaveBeenCalled()
  queueRemoval(store, id)
  await manager.tick()
  expect(revoke).toHaveBeenCalledWith(grant.credential)
  expect(store.all('SELECT * FROM social_grants')).toEqual([])
  expect(store.all('SELECT * FROM social_claims')).toEqual([])
})

it('rechecks authorization daily, retries temporary failures and removes a definitively lost channel', async () => {
  const { manager, store, grant, valid, revoke, channel, link, advance } = setup()
  link()
  await manager.tick()
  expect(valid).not.toHaveBeenCalled()
  advance(day)
  await manager.tick()
  expect(valid).toHaveBeenCalledWith(grant.credential, channel.subject)
  advance(2 * day)
  valid.mockRejectedValueOnce(new Error('temporary'))
  await manager.tick()
  expect(store.all('SELECT id FROM social_links')).toHaveLength(1)
  await manager.tick()
  expect(valid).toHaveBeenCalledTimes(2)
  advance(2 * day + 3600000)
  valid.mockResolvedValue(false)
  await manager.tick()
  expect(store.all('SELECT id FROM social_links')).toHaveLength(0)
  expect(store.all('SELECT id FROM social_grants')).toHaveLength(0)
  expect(revoke).toHaveBeenCalledTimes(1)
})

it('removes an expired connection immediately and gives up a failed revocation within a day', async () => {
  const { manager, store, link, advance, revoke } = setup()
  link()
  advance(28 * day)
  expireLinks(store)
  expect(store.all('SELECT id FROM social_links')).toEqual([])
  revoke.mockRejectedValue(new Error('offline'))
  await manager.tick()
  await manager.tick()
  expect(revoke).toHaveBeenCalledTimes(1)
  advance(28 * day + 3600000)
  await manager.tick()
  expect(revoke).toHaveBeenCalledTimes(2)
  advance(29 * day + 1)
  await manager.tick()
  expect(store.all('SELECT id FROM social_grants')).toEqual([])
})

it('does not let an in-flight refresh undo disconnect and serializes revocation', async () => {
  const { manager, store, link, advance, valid, revoke } = setup()
  link()
  advance(day)
  const active = Promise.withResolvers<boolean>()
  valid.mockReturnValue(active.promise)
  const checking = manager.tick()
  const { id } = store.one<{ id: string }>('SELECT id FROM social_links')!
  disconnect(store, 'sample_tara', id)
  const next = manager.tick()
  active.resolve(true)
  await Promise.all([checking, next])
  await manager.tick()
  expect(revoke).toHaveBeenCalledTimes(1)
  expect(store.all('SELECT id FROM social_grants')).toEqual([])
})

it('cleans up temporary consent on expiry, and retires an unused or closed account grant', async () => {
  const { manager, store, grant, link, advance, revoke } = setup()
  manager.reserve({ ...grant, accounts: [] }, Date.now() + 600000)
  advance(600001)
  await manager.tick()
  expect(revoke).toHaveBeenCalledTimes(1)
  link()
  forgetSocial(store, 'sample_tara')
  await manager.tick()
  expect(revoke).toHaveBeenCalledTimes(2)
  expect(store.all('SELECT id FROM social_grants')).toEqual([])
})

it('bounds failed revocation of abandoned provisional consent even if a restart lost the pending flow', async () => {
  const { manager, store, grant, advance, revoke, key, youtube } = setup()
  manager.reserve(grant, Date.now() + 600000)
  const restarted = grantManager(store, { key, youtube })
  revoke.mockRejectedValue(new Error('temporary'))
  advance(600001)
  await restarted.tick()
  expect(revoke).toHaveBeenCalledTimes(1)
  advance(day + 600001)
  await restarted.tick()
  expect(store.all('SELECT id FROM social_grants')).toHaveLength(0)
})

it('reads figures only through the member’s own live connection', async () => {
  const { manager, link, youtube, channel, grant, advance } = setup()
  await expect(manager.figures('sample_tara', 'abcdefghijk')).rejects.toThrow(/Connect your YouTube/)
  link()
  await expect(manager.figures('sample_tara', 'abcdefghijk')).resolves.toEqual({ views: 1200, likes: 90 })
  expect(youtube.figures).toHaveBeenCalledWith(grant.credential, channel.subject, 'abcdefghijk')
  await expect(manager.figures('sample_kabir', 'abcdefghijk')).rejects.toThrow(/Connect your YouTube/)
  advance(29 * day)
  await expect(manager.figures('sample_tara', 'abcdefghijk')).rejects.toThrow(/Connect your YouTube/)
})
