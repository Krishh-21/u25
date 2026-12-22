import { expect, it } from 'vitest'
import { normalizeHandle } from '../server/social/handles.ts'

it('accepts an Instagram username or shared profile address and drops tracking data', () => {
  for (const name of [
    '  Film.Team_7  ',
    '@Film.Team_7',
    'instagram.com/Film.Team_7',
    'https://www.instagram.com/Film.Team_7/?igsh=test',
    'https://m.instagram.com/FILM.TEAM_7/#about',
  ])
    expect(normalizeHandle(name)).toBe('film.team_7')
})

it('rejects non-profile addresses, alternate destinations and malformed handles', () => {
  for (const name of [
    '',
    '@@maker',
    'two words',
    '..',
    'a..b',
    '.hi',
    'a.',
    'a'.repeat(31),
    'https://example.org/creator',
    'https://www.instagram.com@private.test/studio',
    'https://instagram.com/p/123',
    'https://instagram.com/reel',
    'https://instagram.com/direct/',
    'https://instagram.com/a/../name',
    'https://instagram.com/%6Eame',
    'https://instagram.com/creator%2Fstory',
    'a\nb',
    'http://www.instagram.com/creator',
    'www.instagram.com:9000/a',
    'https://instagram.com/account?x=\ntext',
    'instagram.com/',
    'https://instagram.com/directory/name',
  ])
    expect(() => normalizeHandle(name)).toThrow(/Instagram/)
})
