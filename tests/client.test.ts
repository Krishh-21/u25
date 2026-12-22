import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, expectMember } from '../shared/api.ts'

afterEach(() => vi.unstubAllGlobals())

describe('same-origin protocol', () => {
  it('pins changes to the account currently displayed in the tab while refresh works after a switch', async () => {
    const fn = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ success: true, data: {} })))
    vi.stubGlobal('fetch', fn)
    expectMember('sample_tara')
    await api.edit({ name: 'Editor' })
    await api.state()
    expectMember(null)
    await api.demo('sample_kabir')
    expect(fn.mock.calls.map((call) => call[1].headers['X-Featfolk-Actor'])).toEqual([
      'sample_tara',
      undefined,
      'guest',
    ])
  })
  it('keeps one-use codes and account downloads in the POST body and calendar links relative', async () => {
    const fn = vi
      .fn()
      .mockImplementation(() => Promise.resolve(Response.json({ success: true, data: { code: 'new' } })))
    vi.stubGlobal('fetch', fn)
    const reset = {
      email: 'one@example.test',
      role: 'creator' as const,
      code: 'one use',
      password: 'new password',
    }
    expect(await api.issueRecovery('before')).toEqual({ code: 'new' })
    expect(await api.recover(reset)).toEqual({ code: 'new' })
    await api.exportData('after')
    expect(fn.mock.calls.map(([url, options]) => [url, options.method, JSON.parse(options.body)])).toEqual([
      ['/api/v1/auth/recovery-code', 'POST', { current: 'before' }],
      ['/api/v1/auth/recover', 'POST', reset],
      ['/api/v1/me/export', 'POST', { current: 'after' }],
    ])
    expect(api.calendarUrl('a/b')).toBe('/api/v1/collabs/a%2Fb/deadline.ics')
  })
  it('posts the chosen role with a request header and unwraps successful responses', async () => {
    const fn = vi
      .fn()
      .mockResolvedValue(Response.json({ success: true, data: { email: 'sample@example.test' } }))
    vi.stubGlobal('fetch', fn)
    expect(
      await api.login({ role: 'creator', email: 'sample@example.test', password: 'placeholder' }),
    ).toHaveProperty('email')
    expect(fn.mock.calls[0][0]).toBe('/api/v1/auth/login')
    expect(fn.mock.calls[0][1].headers['X-Featfolk']).toBe('1')
    expect(JSON.parse(fn.mock.calls[0][1].body).role).toBe('creator')
  })
  it('returns a useful message even on a non-JSON service failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('invalid', { status: 500 })))
    await expect(api.state()).rejects.toThrow('service')
  })
  it('surfaces a rejected action without losing the status', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { success: false, error: { code: 'STALE', message: 'Reload first.' } },
            { status: 409 },
          ),
        ),
    )
    await expect(api.decide('a/b', { version: 2, action: 'accept' })).rejects.toMatchObject({
      status: 409,
      code: 'STALE',
    })
  })
})
