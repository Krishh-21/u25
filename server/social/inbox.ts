import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { check } from '../errors.ts'
import { normalizeHandle } from './handles.ts'
import { checkMetaSignature, instagramId, instagramProfile, instagramToken, metaJson } from './instagram.ts'
import type { IncomingProof, InstagramInbox } from './types.ts'

type InboxSettings = {
  accountId: string
  username: string
  token: string
  appSecret: string
  verifyToken: string
}
const subscription = z.object({
  'hub.mode': z.literal('subscribe'),
  'hub.verify_token': z.string().min(1).max(1024),
  'hub.challenge': z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
})
const envelope = z.object({ object: z.string(), entry: z.array(z.unknown()) })
const delivery = z.object({ id: instagramId, messaging: z.array(z.unknown()) })
const flags = {
  is_echo: z.literal(false).optional(),
  is_self: z.literal(false).optional(),
  is_deleted: z.literal(false).optional(),
  is_unsupported: z.literal(false).optional(),
}
const plainMessage = z.object({
  ...flags,
  sender: z.object({ id: instagramId }),
  recipient: z.object({ id: instagramId }),
  timestamp: z.number().int(),
  postback: z.never().optional(),
  read: z.never().optional(),
  message_edit: z.never().optional(),
  message: z.object({
    ...flags,
    mid: z.string().min(1).max(1024),
    text: z.string().regex(/^FF-[A-F0-9]{16}$/),
    attachments: z.never().optional(),
    quick_reply: z.never().optional(),
    reply_to: z.never().optional(),
  }),
})

function collect(bytes: Buffer, accountId: string): IncomingProof[] {
  const notification = envelope.safeParse(metaJson(bytes))
  check(notification.success, 'Invalid Instagram notification.')
  if (notification.data.object !== 'instagram') return []
  const now = Date.now()
  const seen = new Set<string>()
  const results: IncomingProof[] = []
  for (const entry of notification.data.entry) {
    const batch = delivery.safeParse(entry)
    if (!batch.success || batch.data.id !== accountId) continue
    for (const item of batch.data.messaging) {
      const event = plainMessage.safeParse(item)
      if (!event.success) continue
      const { sender, recipient, message, timestamp } = event.data
      if (recipient.id !== accountId || sender.id === accountId || seen.has(message.mid)) continue
      if (timestamp < now - 600_000 || timestamp > now + 60_000) continue
      seen.add(message.mid)
      results.push({ sender: sender.id, code: message.text, timestamp })
    }
  }
  return results
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest()
}

export function instagramInbox({
  accountId,
  username,
  token,
  appSecret,
  verifyToken,
}: InboxSettings): InstagramInbox {
  check(
    instagramId.safeParse(accountId).success &&
      instagramToken.safeParse(token).success &&
      instagramToken.safeParse(appSecret).success &&
      instagramToken.max(1024).safeParse(verifyToken).success,
    'Instagram inbox is not configured.',
  )
  const handle = normalizeHandle(username)
  const expectedToken = digest(verifyToken)
  return {
    handle: '@' + handle,
    url: 'https://ig.me/m/' + handle,
    challenge(query) {
      const result = subscription.safeParse(query)
      checkMetaSignature(
        result.success && timingSafeEqual(expectedToken, digest(result.data['hub.verify_token'])),
      )
      return result.data['hub.challenge']
    },
    proofs(bytes, signature) {
      check(Buffer.isBuffer(bytes) && bytes.length <= 1024 * 1024, 'Invalid Instagram notification.')
      checkMetaSignature(/^sha256=[a-fA-F0-9]{64}$/.test(signature))
      const expected = createHmac('sha256', appSecret).update(bytes).digest()
      checkMetaSignature(timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex')))
      return collect(bytes, accountId)
    },
    sender(id) {
      return instagramProfile(id, token, 'dm')
    },
  }
}
