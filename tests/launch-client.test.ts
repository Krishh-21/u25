import { afterEach, expect, it, vi } from 'vitest'
import { api, expectMember } from '../shared/api.ts'

afterEach(() => {
  expectMember(null)
  vi.unstubAllGlobals()
})

it('sends proof, permission and operator requests only in authenticated request bodies', async () => {
  const fn = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ success: true, data: {} })))
  vi.stubGlobal('fetch', fn)
  expectMember(null)
  const login = { email: 'client@example.test', role: 'creator' as const }
  const confirm = { ...login, code: '12345678', password: 'test-long-password' }
  await api.emailCode({ ...login, purpose: 'signup' })
  await api.resetEmail(confirm)
  expectMember('member')
  await api.edit({ headline: 'Test draft' }, 'onboarding')
  await api.acceptTerms('release-1')
  await api.requestCheck('https://example.org/portfolio')
  await api.cancelCheck()
  await api.support('payment', 'I need to check the transfer status.')
  await api.checkout('a/b', 12)
  await api.refreshPayment('a/b')
  await api.closeAccount('confirmation')
  expect(
    fn.mock.calls.map(([path, init]) => [
      path,
      init.method,
      init.headers['X-Featfolk-Actor'],
      init.body && JSON.parse(init.body),
    ]),
  ).toEqual([
    ['/api/v1/auth/email-code', 'POST', 'guest', { ...login, purpose: 'signup' }],
    ['/api/v1/auth/reset-email', 'POST', 'guest', confirm],
    ['/api/v1/me/onboarding', 'PATCH', 'member', { headline: 'Test draft' }],
    ['/api/v1/me/terms', 'POST', 'member', { policyVersion: 'release-1', adult: true }],
    ['/api/v1/me/check', 'POST', 'member', { url: 'https://example.org/portfolio' }],
    ['/api/v1/me/check', 'DELETE', 'member', undefined],
    [
      '/api/v1/me/support',
      'POST',
      'member',
      { topic: 'payment', message: 'I need to check the transfer status.' },
    ],
    ['/api/v1/collabs/a%2Fb/checkout', 'POST', 'member', { version: 12 }],
    ['/api/v1/collabs/a%2Fb/payment/refresh', 'POST', 'member', undefined],
    ['/api/v1/me/close', 'POST', 'member', { current: 'confirmation' }],
  ])
})
