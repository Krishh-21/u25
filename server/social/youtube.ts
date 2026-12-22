import { createHash } from 'node:crypto'
import { z } from 'zod'
import { Problem } from '../errors.ts'
import type { Candidate, VideoFigures, YouTubeClient } from './types.ts'

type GoogleConfig = { clientId: string; clientSecret: string; redirectUri: string }

const scope = 'https://www.googleapis.com/auth/youtube.readonly'
const tokenUrl = 'https://oauth2.googleapis.com/token'
const revokeUrl = 'https://oauth2.googleapis.com/revoke'
const channelsUrl = 'https://youtube.googleapis.com/youtube/v3/channels'
const videosUrl = 'https://youtube.googleapis.com/youtube/v3/videos'
const pageLimit = 4
const byteLimit = 128 * 1024
const deadline = () => AbortSignal.timeout(8000)
const opaque = z.string().regex(/^[!-~]{1,4096}$/)
const pkce = z.string().regex(/^[a-zA-Z0-9._~-]{43,128}$/)
const id = z.string().regex(/^UC[a-zA-Z0-9_-]{22}$/)
const token = z.object({
  access_token: opaque,
  token_type: z
    .string()
    .regex(/^bearer$/i)
    .optional(),
  scope: z.literal(scope).optional(),
  error: z.never().optional(),
})
const grant = token.extend({ refresh_token: opaque })
const invalidGrant = z.object({
  error: z.literal('invalid_grant'),
  // Reauthentication requested under a Workspace policy can share the same error code.
  error_subtype: z.never().optional(),
})
const invalidToken = z.object({ error: z.literal('invalid_token') })
const noChannel = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.literal('youtubeSignupRequired') })).nonempty() }),
})
const item = z.object({ id, snippet: z.unknown().optional(), statistics: z.unknown().optional() })
const page = z.object({
  items: z.array(item).max(50).optional(),
  nextPageToken: opaque.optional(),
  pageInfo: z.object({ totalResults: z.number().int().nonnegative() }).optional(),
  error: z.never().optional(),
})
const snippet = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((value) => !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value)),
})
const tally = z
  .string()
  .regex(/^\d{1,16}$/)
  .transform(Number)
  .refine(Number.isSafeInteger)
const videos = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: z.object({ channelId: id }),
        statistics: z.object({
          viewCount: tally,
          likeCount: tally.optional(),
          commentCount: tally.optional(),
        }),
      }),
    )
    .max(1)
    .optional(),
  error: z.never().optional(),
})
const publicCount = z.object({
  hiddenSubscriberCount: z.literal(false),
  subscriberCount: z
    .string()
    .regex(/^\d{1,16}$/)
    .transform(Number)
    .refine(Number.isSafeInteger),
})

function unavailable(): never {
  throw new Problem(503, 'SOCIAL_UNAVAILABLE', 'YouTube could not complete the check. Try again later.')
}

function checked<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value)
  return parsed.success ? parsed.data : unavailable()
}

function candidate(channel: z.infer<typeof item>): Candidate {
  // A channel owner can see hidden subscriber counts. Only explicitly public counts may leave here.
  const count = publicCount.safeParse(channel.statistics)
  return {
    provider: 'youtube',
    subject: channel.id,
    label: checked(snippet, channel.snippet).title,
    url: 'https://www.youtube.com/channel/' + channel.id,
    ...(count.success ? { audience: count.data.subscriberCount } : {}),
  }
}

async function readJson(response: Response): Promise<unknown> {
  if (!response.body) return unavailable()
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let text = ''
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    bytes += chunk.value.byteLength
    if (bytes > byteLimit) {
      await reader.cancel()
      return unavailable()
    }
    text += decoder.decode(chunk.value, { stream: true })
  }
  return JSON.parse(text + decoder.decode())
}

async function request(url: string, signal: AbortSignal, init: RequestInit) {
  try {
    const response = await fetch(url, { ...init, signal, redirect: 'error' })
    const status = response.status
    if (url === revokeUrl && status === 200) {
      await response.body?.cancel()
      return { status, data: null }
    }
    if (status !== 200 && status !== 400 && status !== 401) {
      await response.body?.cancel()
      return unavailable()
    }
    return { status, data: await readJson(response) }
  } catch {
    // Network errors, JSON diagnostics and Google's error descriptions can contain credentials.
    return unavailable()
  }
}

function post(url: typeof tokenUrl | typeof revokeUrl, values: Record<string, string>, signal: AbortSignal) {
  return request(url, signal, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(values),
  })
}

async function owned(access: string, details: boolean, signal: AbortSignal) {
  const channels = new Map<string, z.infer<typeof item>>()
  const cursors = new Set<string>()
  let cursor: string | undefined
  let total: number | undefined
  for (let index = 0; index < pageLimit; index++) {
    const params = new URLSearchParams({
      part: details ? 'id,snippet,statistics' : 'id',
      fields:
        'nextPageToken,pageInfo(totalResults),items(' +
        (details ? 'id,snippet(title),statistics(subscriberCount,hiddenSubscriberCount)' : 'id') +
        ')',
      mine: 'true',
      maxResults: '50',
      ...(cursor ? { pageToken: cursor } : {}),
    })
    const { status, data } = await request(channelsUrl + '?' + params, signal, {
      method: 'GET',
      headers: { Authorization: 'Bearer ' + access },
    })
    if (status === 401 && index === 0 && noChannel.safeParse(data).success) return []
    if (status !== 200) return unavailable()
    const result = checked(page, data)
    if (!result.items && result.pageInfo?.totalResults !== 0) return unavailable()
    const reported = result.pageInfo?.totalResults
    if (total !== undefined && reported !== undefined && total !== reported) return unavailable()
    total ??= reported
    for (const channel of result.items ?? []) {
      if (channels.has(channel.id)) return unavailable()
      channels.set(channel.id, channel)
    }
    cursor = result.nextPageToken
    if (!cursor) {
      if (total !== undefined && channels.size !== total) return unavailable()
      return Array.from(channels.values())
    }
    if (cursors.has(cursor)) return unavailable()
    cursors.add(cursor)
  }
  // An incomplete listing is never evidence that the member lost access.
  return unavailable()
}

export function youtubeClient({ clientId, clientSecret, redirectUri }: GoogleConfig): YouTubeClient {
  const target = URL.canParse(redirectUri) ? new URL(redirectUri) : undefined
  if (
    !opaque.safeParse(clientId).success ||
    !opaque.safeParse(clientSecret).success ||
    !target ||
    !(target.protocol === 'https:' || (target.protocol === 'http:' && target.hostname === 'localhost')) ||
    target.username ||
    target.password ||
    target.hash ||
    target.href !== redirectUri
  ) {
    throw new Error('Check the YouTube OAuth client settings and HTTPS callback URL.')
  }
  const client = { client_id: clientId, client_secret: clientSecret }
  return {
    authorize(state, verifier) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope,
        state: checked(opaque, state),
        access_type: 'offline',
        prompt: 'consent select_account',
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(checked(pkce, verifier)).digest('base64url'),
      })
      return 'https://accounts.google.com/o/oauth2/v2/auth?' + params
    },
    async exchange(code, verifier) {
      const signal = deadline()
      const { status, data } = await post(
        tokenUrl,
        {
          ...client,
          code: checked(opaque, code),
          code_verifier: checked(pkce, verifier),
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
        },
        signal,
      )
      if (status !== 200) return unavailable()
      const result = checked(grant, data)
      const channels = await owned(result.access_token, true, signal)
      return { credential: result.refresh_token, accounts: channels.map(candidate) }
    },
    async valid(credential, channel) {
      checked(id, channel)
      const signal = deadline()
      const { status, data } = await post(
        tokenUrl,
        {
          ...client,
          grant_type: 'refresh_token',
          refresh_token: checked(opaque, credential),
        },
        signal,
      )
      if (status === 400 && invalidGrant.safeParse(data).success) return false
      if (status !== 200) return unavailable()
      const channels = await owned(checked(token, data).access_token, false, signal)
      return channels.some((item) => item.id === channel)
    },
    async figures(credential, channel, video): Promise<VideoFigures | undefined> {
      checked(id, channel)
      const signal = deadline()
      const renewed = await post(
        tokenUrl,
        { ...client, grant_type: 'refresh_token', refresh_token: checked(opaque, credential) },
        signal,
      )
      if (renewed.status !== 200) return unavailable()
      const params = new URLSearchParams({
        part: 'snippet,statistics',
        fields: 'items(id,snippet(channelId),statistics(viewCount,likeCount,commentCount))',
        id: checked(z.string().regex(/^[\w-]{11}$/), video),
      })
      const { status, data } = await request(videosUrl + '?' + params, signal, {
        method: 'GET',
        headers: { Authorization: 'Bearer ' + checked(token, renewed.data).access_token },
      })
      if (status !== 200) return unavailable()
      const found = checked(videos, data).items?.[0]
      if (!found || found.id !== video || found.snippet.channelId !== channel) return undefined
      const { viewCount, likeCount, commentCount } = found.statistics
      return {
        views: viewCount,
        ...(likeCount !== undefined && { likes: likeCount }),
        ...(commentCount !== undefined && { comments: commentCount }),
      }
    },
    async revoke(credential) {
      const { status, data } = await post(revokeUrl, { token: checked(opaque, credential) }, deadline())
      if (status === 200 || (status === 400 && invalidToken.safeParse(data).success)) return
      return unavailable()
    },
  }
}
