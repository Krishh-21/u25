import { check } from '../errors.ts'

const reserved = new Set([
  'about',
  'accounts',
  'ads',
  'api',
  'challenge',
  'developer',
  'direct',
  'directory',
  'emails',
  'explore',
  'graphql',
  'help',
  'legal',
  'oauth',
  'p',
  'privacy',
  'reel',
  'reels',
  'share',
  'stories',
  'terms',
  'tv',
  'web',
  'www',
])
const profile = /^(?:https:\/\/)?(?:(?:www|m)\.)?instagram\.com\/([a-zA-Z0-9._]{1,30})\/?(?:[?#][^\s\\]*)?$/i

/** Validate the whole input before extracting just a handle. Never fetch a member-supplied address. */
export function normalizeHandle(input: string) {
  const message = 'Enter an Instagram username or a link to the profile.'
  check(typeof input === 'string' && input.length <= 500 && !/[\p{Cc}\p{Cf}]/u.test(input), message)
  const value = input.trim()
  const handle = (profile.exec(value)?.[1] ?? value.replace(/^@/, '')).toLowerCase()
  check(
    /^[a-z0-9_](?:[a-z0-9._]{0,28}[a-z0-9_])?$/.test(handle) &&
      !handle.includes('..') &&
      !reserved.has(handle),
    message,
  )
  return handle
}
