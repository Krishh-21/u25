import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instagramClient } from '../server/social/instagram.ts'

const now = Date.UTC(2026, 10, 1)
const app = {
  clientId: '11111111111111111',
  clientSecret: randomBytes(32).toString('hex'),
  redirectUri: 'https://example.invalid/api/social/instagram/callback',
}
const login = instagramClient(app)
const subject = '999999999999999991'
const accountId = '999999999999999992'
const credential = randomBytes(32).toString('hex')
const token = { access_token: credential, user_id: subject, permissions: 'instagram_business_basic' }
const profile = { id: subject, user_id: accountId, username: 'Example.Mock' }
const network = vi.fn<typeof fetch>()
const unavailable = { status: 503, code: 'SOCIAL_UNAVAILABLE' }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now })
  vi.stubGlobal('fetch', network.mockReset())
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Instagram professional authorization', () => {
  it('rejects incomplete credentials, unsafe return URLs and empty state', () => {
    for (const changes of [
      { clientId: '' },
      { clientSecret: '' },
      { clientSecret: 'invalid\nsecret' },
      { redirectUri: 'invalid' },
      { redirectUri: 'http://example.invalid/' },
      { redirectUri: 'https://user:pass@example.invalid/' },
      { redirectUri: 'https://example.invalid/#fragment' },
      { redirectUri: 'https://example.invalid/path/../other' },
    ])
      expect(() => instagramClient({ ...app, ...changes })).toThrow()
    expect(() => login.authorize('', '')).toThrow()
  })

  it('requests only the professional profile permission and carries the exact state', () => {
    const state = 'one-time+state/with=characters'
    const url = new URL(login.authorize(state, 'private-verifier'))
    expect(url.origin + url.pathname).toBe('https://www.instagram.com/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: app.clientId,
      redirect_uri: app.redirectUri,
      response_type: 'code',
      scope: 'instagram_business_basic',
      enable_fb_login: 'false',
      force_reauth: 'true',
      state,
    })
    expect(network).not.toHaveBeenCalled()
  })

  it('exchanges a code server-side and keeps app and account IDs exact without returning the token', async () => {
    const exchange = JSON.stringify({ data: [token] }).replace('"' + subject + '"', subject)
    const user = JSON.stringify({ ...profile, followers_count: 0, unrelated: 'discard' })
      .replace('"' + subject + '"', subject)
      .replace('"' + accountId + '"', accountId)
    network.mockResolvedValueOnce(new Response(exchange)).mockResolvedValueOnce(new Response(user))
    const grant = await login.exchange('valid+code', 'private-verifier')
    expect(grant).toStrictEqual({
      accounts: [
        {
          provider: 'instagram',
          subject,
          accountId,
          label: '@example.mock',
          url: 'https://www.instagram.com/example.mock/',
          audience: 0,
        },
      ],
    })
    expect(network).toHaveBeenCalledTimes(2)
    const [[endpoint, post], [request, get]] = network.mock.calls
    expect(String(endpoint)).toBe('https://api.instagram.com/oauth/access_token')
    expect(post).toMatchObject({ method: 'POST', signal: expect.any(AbortSignal), redirect: 'error' })
    expect(Object.fromEntries(post?.body as FormData)).toEqual({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      grant_type: 'authorization_code',
      redirect_uri: app.redirectUri,
      code: 'valid+code',
    })
    const url = new URL(String(request))
    expect(url.origin + url.pathname).toBe('https://graph.instagram.com/v27.0/me')
    expect(url.searchParams.get('fields')?.split(',').sort()).toEqual([
      'followers_count',
      'id',
      'user_id',
      'username',
    ])
    expect(url.href).not.toContain(credential)
    expect(get).toMatchObject({ signal: expect.any(AbortSignal), redirect: 'error' })
    expect(new Headers(get?.headers).get('authorization')).toBe('Bearer ' + credential)
  })

  it('supports flat grants and omits unavailable metrics', async () => {
    network
      .mockResolvedValueOnce(Response.json({ user_id: subject, access_token: credential }))
      .mockResolvedValueOnce(Response.json(profile))
    const grant = await login.exchange('example', '')
    expect(grant.accounts[0]).not.toHaveProperty('audience')
    expect(grant.accounts[0].subject).toBe(subject)
  })

  it.each([
    { data: [token, token] },
    { data: [] },
    { data: [token], ...token },
    { ...token, error: 'failed' },
    { data: [token], error: 'failed' },
    { ...token, permissions: 'instagram_business_manage_comments' },
    { ...token, user_id: '1/other' },
    { ...token, access_token: '' },
    { ...token, access_token: 'invalid\r\ninjection' },
  ])('declines ambiguous, malformed or insufficient credentials %#', async (response) => {
    network.mockResolvedValueOnce(Response.json(response))
    await expect(login.exchange('example', '')).rejects.toMatchObject(unavailable)
    expect(network).toHaveBeenCalledTimes(1)
  })

  it.each([
    { ...profile, id: '999999999999999999' },
    { ...profile, id: undefined },
    { ...profile, error: 'failed' },
    { ...profile, username: 'https://instagram.com/fake' },
    { ...profile, username: 'stories' },
    { ...profile, user_id: null },
  ])('rejects invalid or conflicting Graph identities %#', async (response) => {
    network.mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(Response.json(response))
    await expect(login.exchange('example', '')).rejects.toMatchObject(unavailable)
  })

  it('blocks malformed callback codes before making a request', async () => {
    await expect(login.exchange('', '')).rejects.toMatchObject({ status: 400 })
    await expect(login.exchange('x'.repeat(8193), '')).rejects.toMatchObject({ status: 400 })
    expect(network).not.toHaveBeenCalled()
  })

  it('rejects oversized, redirected, malformed or failed responses and hides transport details', async () => {
    network
      .mockRejectedValueOnce(new Error(credential))
      .mockResolvedValueOnce(new Response(credential, { status: 429 }))
      .mockResolvedValueOnce(Response.redirect('https://example.invalid/'))
      .mockResolvedValueOnce(new Response(credential))
      .mockResolvedValueOnce(new Response(null))
      .mockResolvedValueOnce(new Response(JSON.stringify(token), { headers: { 'content-length': '900000' } }))
      .mockResolvedValueOnce(Response.json({ ...token, unused: 'x'.repeat(65537) }))
    for (let index = 0; index < 7; index++) {
      await expect(login.exchange('example', '')).rejects.toMatchObject({
        ...unavailable,
        message: expect.not.stringContaining(credential),
      })
    }
    expect(network).toHaveBeenCalledTimes(7)
  })
})

const data = { algorithm: 'HMAC-SHA256', issued_at: now / 1000, user_id: subject }

function signed(body: string, secret = app.clientSecret) {
  const encoded = Buffer.from(body).toString('base64url')
  return createHmac('sha256', secret).update(encoded).digest('base64url') + '.' + encoded
}

describe('Instagram revocation and deletion callbacks', () => {
  it('returns the authenticated event time in milliseconds to protect subsequent connections', () => {
    const input = signed(JSON.stringify({ ...data, issued_at: now / 1000 - 120, expires: now / 1000 + 3600 }))
    expect(login.signedEvent?.(input)).toStrictEqual({ subject, issuedAt: now - 120000 })
    expect(() => login.signedEvent?.(signed(JSON.stringify(data), 'wrong'))).toThrow(
      expect.objectContaining({ status: 403 }),
    )
  })

  it('accepts authentic Meta requests for the precise app-scoped subject', () => {
    expect(login.signedUser(signed(JSON.stringify(data)))).toBe(subject)
    const numeric = JSON.stringify({ ...data, expires: 0 }).replace('"' + subject + '"', subject)
    expect(login.signedUser(signed(numeric))).toBe(subject)
  })

  it('rejects a bad signature before trying to decode the payload', () => {
    for (const request of [
      signed('{', 'other'),
      signed(JSON.stringify(data)) + 'A',
      'abc.abc',
      'invalid',
      '',
      signed('{}') + '.extra',
    ]) {
      expect(() => login.signedUser(request)).toThrow(expect.objectContaining({ status: 403 }))
    }
  })

  it('rejects malformed data even when signed', () => {
    for (const invalid of [
      '{',
      '[]',
      JSON.stringify({ ...data, user_id: '1?url' }),
      JSON.stringify({ ...data, user_id: 1e40 }),
    ]) {
      expect(() => login.signedUser(signed(invalid))).toThrow(expect.objectContaining({ status: 400 }))
    }
  })

  it('declines stale, expired, future or incompatible signed requests', () => {
    for (const change of [
      { algorithm: 'other' },
      { issued_at: now / 1000 - 3600 },
      { issued_at: now / 1000 + 3600 },
      { expires: now / 1000 - 1 },
    ]) {
      expect(() => login.signedUser(signed(JSON.stringify({ ...data, ...change })))).toThrow(
        expect.objectContaining({ status: 403 }),
      )
    }
  })
})
