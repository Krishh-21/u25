import { describe, expect, it } from 'vitest'
import type { SocialBadge } from '../../../shared/contracts.ts'
import { accountUrl, audience, authorizeUrl, explain, inboxUrl, instagramName, returned, shownBadges } from './social.ts'

describe('reading an Instagram username', () => {
  it.each([
    ['mira.makes', 'mira.makes'], ['  @Mira_Makes ', 'mira_makes'], ['https://www.instagram.com/mira.makes/', 'mira.makes'],
    ['https://instagram.com/mira?igsh=abc#x', 'mira'], ['instagram.com/mira', 'mira'], ['https://m.instagram.com/@mira', 'mira'],
  ])('reads %s', (typed, name) => expect(instagramName(typed)).toBe(name))
  it.each([
    '', '@', 'two words', 'mira@example.com', '.mira', 'mira.', 'a..b', 'x'.repeat(31), 'http://instagram.com/mira', 'https://instagram.com.evil.example/mira',
    'https://user:pass@instagram.com/mira', 'https://instagram.com:8443/mira', 'https://instagram.com/', 'https://instagram.com/p/AbC123', 'https://instagram.com/reel/AbC',
    'https://instagram.com/explore', 'https://youtube.com/@mira', 'javascript:alert(1)',
  ])('refuses %s', typed => expect(instagramName(typed)).toBeNull())
})

describe('addresses that may open', () => {
  it('only follows the exact sign-in page of the chosen platform', () => {
    const instagram = 'https://www.instagram.com/oauth/authorize?client_id=1&state=s'
    const google = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=1&state=s'
    expect(authorizeUrl('instagram', instagram)).toBe(instagram)
    expect(authorizeUrl('youtube', google)).toBe(google)
    expect(authorizeUrl('youtube', instagram)).toBeUndefined()
    expect(authorizeUrl('instagram', google)).toBeUndefined()
    for (const url of [
      'http://www.instagram.com/oauth/authorize', 'https://instagram.com/oauth/authorize', 'https://www.instagram.com/oauth/authorize/../../evil', 'https://www.instagram.com:444/oauth/authorize',
      'https://a:b@www.instagram.com/oauth/authorize', 'https://www.instagram.com.evil.example/oauth/authorize', 'javascript:alert(1)', '/connect', '', undefined,
    ]) expect(authorizeUrl('instagram', url)).toBeUndefined()
  })
  it('only links accounts and the inbox to the platform itself', () => {
    expect(accountUrl('instagram', 'https://www.instagram.com/mira/')).toBe('https://www.instagram.com/mira/')
    expect(accountUrl('youtube', 'https://www.youtube.com/channel/UC1')).toBe('https://www.youtube.com/channel/UC1')
    expect(accountUrl('youtube', 'https://www.instagram.com/mira/')).toBeUndefined()
    expect(accountUrl('instagram', null)).toBeUndefined()
    expect(accountUrl('instagram', 'http://www.instagram.com/mira/')).toBeUndefined()
    expect(inboxUrl('https://ig.me/m/studio')).toBe('https://ig.me/m/studio')
    expect(inboxUrl('https://www.instagram.com/studio/')).toBe('https://www.instagram.com/studio/')
    expect(inboxUrl('https://ig.me.evil.example/m/studio')).toBeUndefined()
  })
})

describe('what people read', () => {
  it('names an audience the way the platform does, and leaves out a missing one', () => {
    expect(audience({ provider: 'instagram', audience: 120400 })).toBe('1,20,400 followers')
    expect(audience({ provider: 'youtube', audience: 1 })).toBe('1 subscriber')
    expect(audience({ provider: 'youtube', audience: 0 })).toBe('0 subscribers')
    expect(audience({ provider: 'youtube' })).toBe('')
  })
  it('explains known problems in plain words and trusts the service for the rest', () => {
    expect(explain({ code: 'SOCIAL_EXPIRED', message: 'raw' })).toMatch(/ran out/)
    expect(explain({ code: 'SOCIAL_CONFLICT', message: 'raw' })).toMatch(/already connected/)
    expect(explain({ code: 'SOCIAL_UNAVAILABLE', message: 'raw' })).toMatch(/Nothing was connected/)
    expect(explain({ code: 'DM_WAITING', message: 'raw' })).toMatch(/haven’t seen/)
    expect(explain({ code: 'VALIDATION', message: 'Check that name.' })).toBe('Check that name.')
  })
  it('knows only the results it is meant to', () => {
    expect(returned('?result=empty')).toBe('empty')
    expect(returned('?result=connected')).toBeNull()
    expect(returned('?result=toString')).toBeNull()
    expect(returned('')).toBeNull()
  })
  it('never shows a practice badge on a real site', () => {
    const badge = (practice: boolean): SocialBadge => ({ provider: 'instagram', label: '@mira', url: null, checkedAt: '', expiresAt: '', practice })
    expect(shownBadges([badge(true), badge(false)], true)).toHaveLength(2)
    expect(shownBadges([badge(true), badge(false)], false)).toEqual([badge(false)])
    expect(shownBadges(undefined, true)).toEqual([])
  })
})
