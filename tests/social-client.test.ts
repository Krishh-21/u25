import { afterEach, expect, it, vi } from 'vitest'
import { api, expectMember } from '../shared/api.ts'

afterEach(() => {
  expectMember(null)
  vi.unstubAllGlobals()
})

it('binds each social write to the displayed member and keeps handles and decisions in request bodies', async () => {
  const fn = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ success: true, data: {} })))
  vi.stubGlobal('fetch', fn)
  expectMember('member')
  await api.pendingSocial()
  await api.startSocial('instagram')
  await api.startSocial('youtube')
  await api.startSocialDm('@studio')
  await api.practiceSocialDm('one')
  await api.verifySocialDm('one')
  await api.cancelSocial('one')
  await api.connectSocial('two', 1, false)
  await api.showSocial('linked', true)
  await api.disconnectSocial('linked')
  expect(
    fn.mock.calls.map(([path, init]) => [
      path,
      init.method,
      init.headers['X-Featfolk-Actor'],
      init.body && JSON.parse(init.body),
    ]),
  ).toEqual([
    ['/api/v1/me/social/pending', 'POST', 'member', undefined],
    ['/api/v1/me/social/login', 'POST', 'member', { provider: 'instagram' }],
    ['/api/v1/me/social/login', 'POST', 'member', { provider: 'youtube' }],
    ['/api/v1/me/social/dm', 'POST', 'member', { username: '@studio' }],
    ['/api/v1/me/social/practice', 'POST', 'member', { id: 'one' }],
    ['/api/v1/me/social/verify', 'POST', 'member', { id: 'one' }],
    ['/api/v1/me/social/cancel', 'POST', 'member', { id: 'one' }],
    ['/api/v1/me/social/connect', 'POST', 'member', { id: 'two', choice: 1, visible: false }],
    ['/api/v1/me/social/visibility', 'POST', 'member', { id: 'linked', visible: true }],
    ['/api/v1/me/social/disconnect', 'POST', 'member', { id: 'linked' }],
  ])
})
