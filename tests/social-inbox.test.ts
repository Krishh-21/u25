import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instagramInbox } from '../server/social/inbox.ts'

const now = Date.UTC(2026, 10, 1)
const options = {
  accountId: '999999999999999998',
  username: 'Mock.Inbox',
  token: randomBytes(32).toString('hex'),
  appSecret: randomBytes(32).toString('hex'),
  verifyToken: randomBytes(32).toString('hex'),
}
const inbox = instagramInbox(options)
const network = vi.fn<typeof fetch>()
const code = 'FF-1234567890ABCDEF'
const sender = '999999999999999997'
const message = { mid: 'test-message-id', text: code }
const event = {
  sender: { id: sender },
  recipient: { id: options.accountId },
  message,
  timestamp: now - 1000,
}
const query = {
  'hub.mode': 'subscribe',
  'hub.verify_token': options.verifyToken,
  'hub.challenge': '1234567890',
}
function webhook(messaging: unknown[], id = options.accountId) {
  return { object: 'instagram', entry: [{ time: now, id, messaging }] }
}
function signature(bytes: Buffer) {
  return 'sha256=' + createHmac('sha256', options.appSecret).update(bytes).digest('hex')
}
function proofs(payload: unknown) {
  const bytes = Buffer.from(JSON.stringify(payload))
  return inbox.proofs(bytes, signature(bytes))
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now })
  vi.stubGlobal('fetch', network.mockReset())
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Instagram inbox callback', () => {
  it('fails closed on a malformed recipient or missing server secrets', () => {
    for (const changes of [
      { accountId: 'invalid' },
      { token: 'invalid\r\ntoken' },
      { appSecret: '' },
      { verifyToken: '' },
      { verifyToken: 'x'.repeat(1025) },
    ]) {
      expect(() => instagramInbox({ ...options, ...changes })).toThrow()
    }
  })

  it('exposes only the operator handle and message link, verifies and echoes the GET challenge', () => {
    expect(JSON.parse(JSON.stringify(inbox))).toEqual({
      handle: '@mock.inbox',
      url: 'https://ig.me/m/mock.inbox',
    })
    expect(inbox.challenge(query)).toBe('1234567890')
  })
  it('rejects incorrect modes, tokens and ambiguous or unsafe challenges', () => {
    for (const invalid of [
      undefined,
      null,
      {},
      { ...query, 'hub.mode': 'other' },
      { ...query, 'hub.verify_token': 'invalid' },
      { ...query, 'hub.verify_token': '0'.repeat(64) },
      { ...query, 'hub.verify_token': [options.verifyToken] },
      { ...query, 'hub.challenge': '<script>' },
      { ...query, 'hub.challenge': ['1', '2'] },
    ]) {
      expect(() => inbox.challenge(invalid)).toThrow(expect.objectContaining({ status: 403 }))
    }
  })
  it('requires a valid SHA-256 signature over the exact bytes before parsing', () => {
    const bytes = Buffer.from(JSON.stringify(webhook([event])))
    for (const wrong of [
      '',
      signature(bytes).replace('sha256', 'sha1'),
      signature(Buffer.from('unrelated')),
      signature(bytes) + '00',
    ]) {
      expect(() => inbox.proofs(bytes, wrong)).toThrow(expect.objectContaining({ status: 403 }))
    }
    expect(() => inbox.proofs(Buffer.from('{'), signature(bytes))).toThrow(
      expect.objectContaining({ status: 403 }),
    )
    expect(() => inbox.proofs(Buffer.concat([bytes, Buffer.from('\n')]), signature(bytes))).toThrow(
      expect.objectContaining({ status: 403 }),
    )
  })
  it('handles malformed, excessively large or invalid UTF-8 payloads safely', () => {
    for (const bytes of [
      Buffer.from('{'),
      Buffer.from([0xff]),
      Buffer.from('{}'),
      Buffer.from('null'),
      Buffer.alloc(1024 * 1024 + 1),
    ]) {
      expect(() => inbox.proofs(bytes, signature(bytes))).toThrow(expect.objectContaining({ status: 400 }))
    }
  })
  it('extracts only exact proof messages from the intended inbox and preserves the provider timestamp and IDs', () => {
    const another = {
      ...event,
      timestamp: now - 500,
      message: { mid: 'test-other', text: 'FF-AABBCCDDEEFF0011' },
    }
    const batch = webhook([null, { ...event, read: {} }, event, event])
    batch.entry.push(...webhook([another]).entry)
    const text = JSON.stringify(batch, null, 2)
      .replaceAll('"' + sender + '"', sender)
      .replaceAll('"' + options.accountId + '"', options.accountId)
    const bytes = Buffer.from(text)
    expect(inbox.proofs(bytes, signature(bytes))).toStrictEqual([
      { sender, code, timestamp: event.timestamp },
      { sender, code: another.message.text, timestamp: another.timestamp },
    ])
    expect(network).not.toHaveBeenCalled()
  })
  it('ignores other products, unrelated subscriptions, other inboxes and self traffic', () => {
    expect(proofs({ ...webhook([event]), object: 'page' })).toEqual([])
    expect(proofs(webhook([event], '42'))).toEqual([])
    expect(proofs({ object: 'instagram', entry: [null, { id: options.accountId, changes: [] }] })).toEqual([])
    expect(
      proofs(
        webhook([
          { ...event, recipient: { id: '42' } },
          { ...event, sender: event.recipient },
          { ...event, sender: { id: 'foo' } },
          { ...event, sender: null },
          { ...event, message: undefined },
          { ...event, is_self: true },
          { ...event, is_echo: true },
          { ...event, postback: {} },
        ]),
      ),
    ).toEqual([])
  })
  it('ignores attachments, unsupported messages, echoes, edits, deleted messages and partial or padded codes', () => {
    const invalid = [
      { is_echo: true },
      { is_self: true },
      { is_deleted: true },
      { is_unsupported: true },
      { attachments: [{}] },
      { quick_reply: {} },
      { reply_to: {} },
      { mid: '' },
      ...[
        'test',
        ' ' + code,
        code + '\n',
        code + 'X',
        code.toLowerCase(),
        code.slice(0, -1),
        code + '🕰️',
      ].map((text) => ({ text })),
    ]
    expect(
      proofs(webhook(invalid.map((fields) => ({ ...event, message: { ...message, ...fields } })))),
    ).toEqual([])
  })
  it('ignores stale or future events and never uses batch delivery time as proof', () => {
    const timestamps = [now - 600001, now + 120000, now / 1000, '0', null, undefined]
    expect(proofs(webhook(timestamps.map((timestamp) => ({ ...event, timestamp }))))).toEqual([])
  })
})

describe('sender lookup', () => {
  it('checks the sender’s scoped ID with the operator token and maps the singular follower field', async () => {
    network.mockResolvedValueOnce(
      Response.json({ id: sender, username: 'Mock.Member', follower_count: 203, other: 'discard' }),
    )
    expect(await inbox.sender(sender)).toStrictEqual({
      provider: 'instagram',
      subject: sender,
      label: '@mock.member',
      url: 'https://www.instagram.com/mock.member/',
      audience: 203,
    })
    const [[request, init]] = network.mock.calls
    const url = new URL(String(request))
    expect(url.origin + url.pathname).toBe('https://graph.instagram.com/v27.0/' + sender)
    expect(url.searchParams.get('fields')?.split(',').sort()).toEqual(['follower_count', 'username'])
    expect(url.href).not.toContain(options.token)
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + options.token)
    expect(init).toMatchObject({ signal: expect.any(AbortSignal), redirect: 'error' })
  })
  it('uses the sender from the signed event when the profile response omits the id', async () => {
    network.mockResolvedValueOnce(Response.json({ username: 'mock.member' }))
    expect(await inbox.sender(sender)).toStrictEqual({
      provider: 'instagram',
      subject: sender,
      label: '@mock.member',
      url: 'https://www.instagram.com/mock.member/',
    })
  })
  it('keeps the identity if no valid metric is available', async () => {
    for (const follower_count of [undefined, null, -1, 0.2, '123', 1e32]) {
      network.mockResolvedValueOnce(Response.json({ id: sender, username: 'mock.member', follower_count }))
      expect(await inbox.sender(sender)).not.toHaveProperty('audience')
    }
  })
  it('rejects invalid sender IDs before fetching and rejects wrong or unavailable profiles', async () => {
    await expect(inbox.sender('1?url')).rejects.toMatchObject({ status: 400 })
    expect(network).not.toHaveBeenCalled()
    for (const profile of [
      { id: '99', username: 'mock.member' },
      { id: sender },
      { error: { message: options.token } },
    ]) {
      network.mockResolvedValueOnce(Response.json(profile))
      await expect(inbox.sender(sender)).rejects.toMatchObject({
        status: 503,
        code: 'SOCIAL_UNAVAILABLE',
        message: expect.not.stringContaining(options.token),
      })
    }
  })
})
