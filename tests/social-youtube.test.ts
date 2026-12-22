import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { youtubeClient } from '../server/social/youtube.ts'

const random = () => randomBytes(32).toString('base64url')
const settings = {
  clientId: random() + '.apps.googleusercontent.com',
  clientSecret: random(),
  redirectUri: 'https://app.example.test/api/v1/social/youtube/callback',
}
const scope = 'https://www.googleapis.com/auth/youtube.readonly'
const tokenUrl = 'https://oauth2.googleapis.com/token'
const revokeUrl = 'https://oauth2.googleapis.com/revoke'
const channelsUrl = 'https://youtube.googleapis.com/youtube/v3/channels'
const code = '4/' + random() + '+&'
const credential = random()
const access = random()
const verifier = random()
const token = { access_token: access, token_type: 'Bearer', scope }
const granted = { ...token, refresh_token: credential }
const id = 'UC' + 'A'.repeat(22)
const secondId = 'UC' + 'B'.repeat(22)
const first = {
  id,
  snippet: { title: 'Studio 1', description: random() },
  statistics: { subscriberCount: '12500', hiddenSubscriberCount: false },
}
const second = {
  id: secondId,
  snippet: { title: 'स्टूडियो 🎤' },
  statistics: { subscriberCount: '8700', hiddenSubscriberCount: true },
}
const noChannel = { error: { errors: [{ reason: 'youtubeSignupRequired' }] } }
const unavailable = { code: 'SOCIAL_UNAVAILABLE', status: 503 }
const request = vi.fn<typeof fetch>()
const client = youtubeClient(settings)

function reply(body: unknown, status = 200) {
  request.mockResolvedValueOnce(Response.json(body, { status }))
}

function call(index: number) {
  const [input, init] = request.mock.calls[index]
  expect(init?.redirect).toBe('error')
  expect(init?.signal).toBeInstanceOf(AbortSignal)
  const url = new URL(String(input))
  return {
    url,
    headers: new Headers(init?.headers),
    method: init?.method,
    body: init?.body,
    signal: init?.signal,
  }
}

function form(index: number, url: string) {
  const sent = call(index)
  expect(sent.url.href).toBe(url)
  expect(sent.method).toBe('POST')
  expect(sent.headers.get('Content-Type')).toContain('application/x-www-form-urlencoded')
  return Object.fromEntries(new URLSearchParams(String(sent.body)))
}

beforeEach(() => {
  request.mockReset()
  vi.stubGlobal('fetch', request)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Google consent and the authorization code', () => {
  it.each([
    { clientId: '' },
    { clientSecret: '' },
    { redirectUri: 'http://app.example.test/callback' },
    { redirectUri: 'http://localhost.example.test/callback' },
    { redirectUri: 'http://127.0.0.1:4176/callback' },
    { redirectUri: 'https://admin@app.example.test/callback' },
    { redirectUri: 'https://app.example.test/callback#fragment' },
    { redirectUri: 'invalid' },
  ])('rejects an unsafe server configuration %#', (bad) => {
    expect(() => youtubeClient({ ...settings, ...bad })).toThrow()
  })

  it('refuses absent state, invalid PKCE and missing credentials before sending anything', async () => {
    expect(() => client.authorize('', verifier)).toThrow()
    expect(() => client.authorize(random(), 'short')).toThrow()
    await expect(client.exchange('', verifier)).rejects.toMatchObject(unavailable)
    await expect(client.exchange(code, 'short')).rejects.toMatchObject(unavailable)
    await expect(client.valid('', id)).rejects.toMatchObject(unavailable)
    await expect(client.valid(credential, '')).rejects.toMatchObject(unavailable)
    await expect(client.revoke('')).rejects.toMatchObject(unavailable)
    expect(request).not.toHaveBeenCalled()
  })

  it('binds the supplied state and a standard S256 challenge to explicit read-only offline consent', () => {
    const state = random()
    const url = new URL(client.authorize(state, 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'))
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: settings.clientId,
      redirect_uri: settings.redirectUri,
      response_type: 'code',
      scope,
      state,
      access_type: 'offline',
      prompt: 'consent select_account',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      code_challenge_method: 'S256',
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('returns only owned channels, their public counts and a private revocation handle', async () => {
    const cursor = 'x+/&mine=false'
    reply(granted)
    reply({ items: [first], nextPageToken: cursor })
    reply({ items: [second] })
    expect(await client.exchange(code, verifier)).toEqual({
      credential,
      accounts: [
        {
          provider: 'youtube',
          subject: id,
          label: first.snippet.title,
          url: 'https://www.youtube.com/channel/' + id,
          audience: 12500,
        },
        {
          provider: 'youtube',
          subject: secondId,
          label: second.snippet.title,
          url: 'https://www.youtube.com/channel/' + secondId,
        },
      ],
    })
    expect(form(0, tokenUrl)).toEqual({
      client_id: settings.clientId,
      client_secret: settings.clientSecret,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: settings.redirectUri,
    })
    for (const index of [1, 2]) {
      const sent = call(index)
      expect(sent.url.origin + sent.url.pathname).toBe(channelsUrl)
      expect(Object.fromEntries(sent.url.searchParams)).toEqual({
        part: 'id,snippet,statistics',
        mine: 'true',
        maxResults: '50',
        fields:
          'nextPageToken,pageInfo(totalResults),items(id,snippet(title),statistics(subscriberCount,hiddenSubscriberCount))',
        ...(index === 2 ? { pageToken: cursor } : {}),
      })
      expect(sent.headers.get('Authorization')).toBe('Bearer ' + access)
      expect(sent.method).toBe('GET')
      expect(sent.body).toBeUndefined()
      expect(sent.signal).toBe(call(0).signal)
    }
    expect(request).toHaveBeenCalledTimes(3)
  })

  it.each([
    undefined,
    { subscriberCount: '1200' },
    { subscriberCount: '8', hiddenSubscriberCount: 'false' },
    { subscriberCount: '-2', hiddenSubscriberCount: false },
    { subscriberCount: '1.2', hiddenSubscriberCount: false },
    { subscriberCount: '9007199254740992', hiddenSubscriberCount: false },
    { subscriberCount: 42, hiddenSubscriberCount: false },
  ])('omits missing, unclear or invalid audience statistics %#', async (statistics) => {
    reply(granted)
    reply({ items: [{ ...first, statistics }] })
    const grant = await client.exchange(code, verifier)
    expect(grant.accounts[0]).not.toHaveProperty('audience')
  })

  it('keeps a public zero', async () => {
    reply(granted)
    reply({ items: [{ ...first, statistics: { subscriberCount: '0', hiddenSubscriberCount: false } }] })
    const grant = await client.exchange(code, verifier)
    expect(grant.accounts[0].audience).toBe(0)
  })

  it.each([
    [200, { items: [] }],
    [200, { pageInfo: { totalResults: 0 } }],
    [401, noChannel],
  ] as const)('returns no choices for an account without a channel %#', async (status, body) => {
    reply(granted)
    reply(body, status)
    expect(await client.exchange(code, verifier)).toEqual({ accounts: [], credential })
  })

  it.each([
    token,
    { ...granted, scope: 'openid' },
    { ...granted, token_type: 'basic' },
    { ...granted, access_token: '\r\n' + random() },
    { ...granted, refresh_token: '' },
  ])('refuses an incomplete or inappropriate grant %#', async (data) => {
    reply(data)
    await expect(client.exchange(code, verifier)).rejects.toMatchObject(unavailable)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it.each([
    { ...first, id: '../' + id },
    { ...first, id: 'https://example.test/' + id },
    { ...first, snippet: { title: '  ' } },
    { ...first, snippet: { title: 'Studio\u202eSpoof' } },
    { ...first, snippet: { title: 'X'.repeat(201) } },
    { id },
  ])('rejects unsafe or incomplete channel metadata %#', async (item) => {
    reply(granted)
    reply({ items: [item] })
    await expect(client.exchange(code, verifier)).rejects.toMatchObject(unavailable)
  })
})

describe('Rechecking channel access', () => {
  it('refreshes privately and checks the selected channel across pages by ID alone', async () => {
    reply(token)
    reply({ items: [{ id: secondId }], nextPageToken: 'two', pageInfo: { totalResults: 2 } })
    reply({ items: [{ id }], pageInfo: { totalResults: 2 } })
    expect(await client.valid(credential, id)).toBe(true)
    expect(form(0, tokenUrl)).toEqual({
      grant_type: 'refresh_token',
      client_id: settings.clientId,
      client_secret: settings.clientSecret,
      refresh_token: credential,
    })
    expect(Object.fromEntries(call(1).url.searchParams)).toEqual({
      part: 'id',
      mine: 'true',
      maxResults: '50',
      fields: 'nextPageToken,pageInfo(totalResults),items(id)',
    })
    expect(call(2).url.searchParams.get('pageToken')).toBe('two')
  })

  it('returns false once a complete result shows the selected channel is gone', async () => {
    reply(token)
    reply({ items: [second] })
    expect(await client.valid(credential, id)).toBe(false)
  })

  it('returns false for an unlinked Google account', async () => {
    reply(token)
    reply(noChannel, 401)
    expect(await client.valid(credential, id)).toBe(false)
  })

  it('returns false for a refresh token Google has rejected', async () => {
    reply({ error: 'invalid_grant' }, 400)
    expect(await client.valid(credential, id)).toBe(false)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it.each([
    [400, { error: 'invalid_client' }],
    [400, { error: 'invalid_grant', error_subtype: 'invalid_rapt' }],
    [429, { error: 'invalid_grant' }],
    [503, { error: 'invalid_grant' }],
    [200, { error: 'invalid_grant' }],
  ] as const)('does not drop a link for an ambiguous refresh failure %#', async (status, data) => {
    reply(data, status)
    await expect(client.valid(credential, id)).rejects.toMatchObject(unavailable)
  })

  it.each([
    [401, { error: { errors: [{ reason: 'authorizationRequired' }] } }],
    [403, { error: { errors: [{ reason: 'quotaExceeded' }] } }],
    [500, noChannel],
    [200, {}],
    [200, { items: [{}] }],
    [200, { items: [], pageInfo: { totalResults: 1 } }],
    [200, { items: [second], nextPageToken: '' }],
    [200, { items: Array(51).fill(second) }],
  ] as const)(
    'does not drop a link on malformed, incomplete or failed channel data %#',
    async (status, data) => {
      reply(token)
      reply(data, status)
      await expect(client.valid(credential, id)).rejects.toMatchObject(unavailable)
    },
  )

  it('stops a pagination cycle before reusing the cursor', async () => {
    reply(token)
    reply({ items: [], nextPageToken: 'again' })
    reply({ items: [], nextPageToken: 'again' })
    await expect(client.valid(credential, id)).rejects.toMatchObject(unavailable)
    expect(request).toHaveBeenCalledTimes(3)
  })

  it.each([
    { items: [{ id: secondId }], pageInfo: { totalResults: 2 } },
    { items: [], pageInfo: { totalResults: 1 } },
  ])('rejects a duplicate channel or a changed total on the next page %#', async (last) => {
    reply(token)
    reply({ items: [{ id: secondId }], pageInfo: { totalResults: 2 }, nextPageToken: 'two' })
    reply(last)
    await expect(client.valid(credential, id)).rejects.toMatchObject(unavailable)
  })

  it('bounds distinct pages and refuses to infer a loss from a partial list', async () => {
    reply(token)
    for (let page = 1; page <= 4; page++) reply({ items: [], nextPageToken: String(page) })
    await expect(client.valid(credential, id)).rejects.toMatchObject(unavailable)
    expect(request).toHaveBeenCalledTimes(5)
  })
})

describe('Credential disposal and transport boundaries', () => {
  it('revokes by secure form post without placing the token in the URL', async () => {
    request.mockResolvedValueOnce(new Response(null))
    await client.revoke(credential)
    expect(form(0, revokeUrl)).toEqual({ token: credential })
  })

  it('ignores the success body when Google acknowledges revocation', async () => {
    request.mockResolvedValueOnce(new Response('OK'))
    await expect(client.revoke(credential)).resolves.toBeUndefined()
  })

  it('refuses an empty successful token response', async () => {
    request.mockResolvedValueOnce(new Response(null))
    await expect(client.valid(credential, id)).rejects.toMatchObject(unavailable)
  })

  it('accepts a token that is already invalid', async () => {
    reply({ error: 'invalid_token' }, 400)
    await expect(client.revoke(credential)).resolves.toBeUndefined()
  })

  it.each([400, 429, 503])('leaves a failed revocation retryable (%i)', async (status) => {
    reply({ error: 'invalid_request' }, status)
    await expect(client.revoke(credential)).rejects.toMatchObject(unavailable)
  })

  it.each(['request', 'body', 'provider'])('masks sensitive details from %s failures', async (source) => {
    if (source === 'request') request.mockRejectedValueOnce(new Error(settings.clientSecret))
    if (source === 'body') request.mockResolvedValueOnce(new Response('bad JSON ' + settings.clientSecret))
    if (source === 'provider') reply({ error: settings.clientSecret }, 400)
    const attempt = client.exchange(code, verifier)
    await expect(attempt).rejects.toMatchObject(unavailable)
    await expect(attempt).rejects.not.toThrow(settings.clientSecret)
  })

  it('caps decoded bytes even when a server omits the content length', async () => {
    request.mockResolvedValueOnce(Response.json({ ...granted, ignored: 'X'.repeat(200_000) }))
    reply({ items: [first] })
    await expect(client.exchange(code, verifier)).rejects.toMatchObject(unavailable)
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('rejects an unexpected status even when it carries a plausible token', async () => {
    reply(granted, 302)
    await expect(client.exchange(code, verifier)).rejects.toMatchObject(unavailable)
    expect(request).toHaveBeenCalledTimes(1)
  })
})

describe('figures for a posted video', () => {
  const video = 'abc-DEF_123'
  const posted = (over: object = {}) => ({
    items: [
      { id: video, snippet: { channelId: id }, statistics: { viewCount: '5400', likeCount: '310' }, ...over },
    ],
  })
  it('asks only for public counts and accepts only the connected channel', async () => {
    reply(token)
    reply(posted())
    await expect(client.figures(credential, id, video)).resolves.toEqual({ views: 5400, likes: 310 })
    const { url, headers } = call(1)
    expect(url.origin + url.pathname).toBe('https://youtube.googleapis.com/youtube/v3/videos')
    expect(url.searchParams.get('id')).toBe(video)
    expect(headers.get('Authorization')).toBe('Bearer ' + access)
    expect(url.href).not.toContain(access)
    for (const answer of [
      posted({ snippet: { channelId: secondId } }),
      posted({ id: 'zzzzzzzzzzz' }),
      { items: [] },
      {},
    ]) {
      reply(token)
      reply(answer)
      await expect(client.figures(credential, id, video)).resolves.toBeUndefined()
    }
  })
  it('never turns a failed or odd reply into a number', async () => {
    reply({ error: 'invalid_grant' }, 400)
    await expect(client.figures(credential, id, video)).rejects.toMatchObject(unavailable)
    for (const [body, status] of [
      [posted({ statistics: { viewCount: '-4' } }), 200],
      [posted({ statistics: {} }), 200],
      [{ error: {} }, 401],
    ] as const) {
      reply(token)
      reply(body, status)
      await expect(client.figures(credential, id, video)).rejects.toMatchObject(unavailable)
    }
    await expect(client.figures(credential, id, '../channels')).rejects.toMatchObject(unavailable)
  })
})
