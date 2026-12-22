import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { check, Problem } from '../errors.ts'
import { normalizeHandle } from './handles.ts'
import type { Candidate, InstagramClient } from './types.ts'

type Settings = { clientId: string; clientSecret: string; redirectUri: string }
const scope = 'instagram_business_basic'
const maxResponse = 64 * 1024
const invalid = 'Invalid Instagram request.'
export const instagramId = z.string().regex(/^[1-9]\d{0,24}$/)
export const instagramToken = z.string().regex(/^[!-~]{1,8192}$/)
const grant = z.object({
  user_id: instagramId,
  access_token: instagramToken,
  error: z.never().optional(),
  data: z.never().optional(),
  permissions: z.string().optional(),
})
const tokenResponse = z.union([
  grant,
  z
    .object({ data: z.tuple([grant]), access_token: z.never().optional(), error: z.never().optional() })
    .transform((value) => value.data[0]),
])
const identity = z.object({
  error: z.never().optional(),
  id: instagramId.optional(),
  user_id: instagramId.optional(),
  username: z.string().regex(/^[a-zA-Z0-9._]{1,30}$/),
  followers_count: z.unknown().optional(),
  follower_count: z.unknown().optional(),
})
const signedData = z.object({
  algorithm: z.string(),
  issued_at: z.number().int(),
  expires: z.number().int().optional(),
  user_id: instagramId,
})

function unavailable(): never {
  throw new Problem(503, 'SOCIAL_UNAVAILABLE', 'Instagram could not confirm this account. Please try again.')
}

export function checkMetaSignature(valid: boolean): asserts valid {
  check(valid, 'Instagram could not verify this request.', 403, 'FORBIDDEN')
}

/** Meta sometimes sends unquoted integer IDs. Use the source digits before JS rounds them. */
export function metaJson(bytes: Buffer): unknown {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return JSON.parse(text, (key, value: unknown, context?: { source?: string }) => {
      if ((key === 'id' || key === 'user_id') && typeof value === 'number') return context?.source
      return value
    })
  } catch {
    throw new Problem(400, 'INVALID', invalid)
  }
}

async function request(url: string, init: RequestInit): Promise<unknown> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(5000), redirect: 'error' })
    if (!response.ok || Number(response.headers.get('content-length')) > maxResponse) {
      await response.body?.cancel()
      return unavailable()
    }
    const reader = response.body?.getReader()
    if (!reader) return unavailable()
    const chunks: Uint8Array[] = []
    let length = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) return metaJson(Buffer.concat(chunks))
      length += value.byteLength
      if (length > maxResponse) {
        await reader.cancel()
        return unavailable()
      }
      chunks.push(value)
    }
  } catch {
    // Upstream details can contain credentials and member data.
    return unavailable()
  }
}

export async function instagramProfile(
  subject: string,
  token: string,
  source: 'login' | 'dm',
): Promise<Candidate> {
  check(instagramId.safeParse(subject).success, invalid)
  const login = source === 'login'
  const path = login
    ? 'me?fields=id,user_id,username,followers_count'
    : subject + '?fields=username,follower_count'
  const response = await request('https://graph.instagram.com/v27.0/' + path, {
    headers: { Authorization: 'Bearer ' + token },
  })
  const result = identity.safeParse(response)
  if (!result.success) return unavailable()
  const user = result.data
  // The messaging path already names the signed sender. Its response can omit id.
  if (user.id !== undefined && user.id !== subject) return unavailable()
  if (login && (!user.id || !user.user_id)) return unavailable()
  const audience = login ? user.followers_count : user.follower_count
  let handle: string
  try {
    handle = normalizeHandle(user.username)
  } catch {
    return unavailable()
  }
  return {
    provider: 'instagram',
    subject,
    ...(login ? { accountId: user.user_id } : {}),
    label: '@' + handle,
    url: 'https://www.instagram.com/' + handle + '/',
    ...(typeof audience === 'number' && Number.isSafeInteger(audience) && audience >= 0 ? { audience } : {}),
  }
}

function signedEvent(input: string, secret: string): { subject: string; issuedAt: number } {
  checkMetaSignature(typeof input === 'string' && input.length <= 16384)
  const pair = /^([a-zA-Z0-9_-]{43})\.([a-zA-Z0-9_-]+)$/.exec(input)
  checkMetaSignature(!!pair)
  const [, signature, payload] = pair
  const expected = createHmac('sha256', secret).update(payload).digest('base64url')
  checkMetaSignature(timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))
  const result = signedData.safeParse(metaJson(Buffer.from(payload, 'base64url')))
  check(result.success, invalid)
  const data = result.data
  const now = Math.floor(Date.now() / 1000)
  checkMetaSignature(
    data.algorithm === 'HMAC-SHA256' &&
      data.issued_at >= now - 600 &&
      data.issued_at <= now + 60 &&
      (!data.expires || data.expires > now),
  )
  return { subject: data.user_id, issuedAt: data.issued_at * 1000 }
}

export function instagramClient({ clientId, clientSecret, redirectUri }: Settings): InstagramClient {
  const callback = URL.canParse(redirectUri) ? new URL(redirectUri) : undefined
  check(
    instagramId.safeParse(clientId).success &&
      instagramToken.safeParse(clientSecret).success &&
      callback &&
      callback.protocol === 'https:' &&
      !callback.username &&
      !callback.password &&
      !callback.hash &&
      callback.href === redirectUri,
    'Check the Instagram login settings and HTTPS callback URL.',
  )
  const common = { client_id: clientId, redirect_uri: redirectUri }
  return {
    authorize(state) {
      check(instagramToken.safeParse(state).success, invalid)
      const params = new URLSearchParams({
        ...common,
        response_type: 'code',
        scope,
        enable_fb_login: 'false',
        force_reauth: 'true',
        state,
      })
      return 'https://www.instagram.com/oauth/authorize?' + params
    },
    async exchange(code) {
      check(instagramToken.safeParse(code).success, invalid)
      const body = new FormData()
      const parameters = { ...common, grant_type: 'authorization_code', client_secret: clientSecret, code }
      for (const [key, value] of Object.entries(parameters)) body.set(key, value)
      const response = await request('https://api.instagram.com/oauth/access_token', { method: 'POST', body })
      const result = tokenResponse.safeParse(response)
      if (!result.success) return unavailable()
      const { access_token, user_id, permissions } = result.data
      if (
        permissions !== undefined &&
        !permissions
          .split(',')
          .map((value) => value.trim())
          .includes(scope)
      )
        return unavailable()
      // The short-lived token is for this one lookup only.
      return { accounts: [await instagramProfile(user_id, access_token, 'login')] }
    },
    signedUser(input) {
      return signedEvent(input, clientSecret).subject
    },
    signedEvent(input) {
      return signedEvent(input, clientSecret)
    },
  }
}
