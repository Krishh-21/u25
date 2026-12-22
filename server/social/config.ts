import { instagramClient } from './instagram.ts'
import { instagramInbox } from './inbox.ts'
import { youtubeClient } from './youtube.ts'
import type { SocialServices } from './types.ts'

const login = ['INSTAGRAM_CLIENT_ID', 'INSTAGRAM_CLIENT_SECRET'] as const
const inbox = [
  'INSTAGRAM_INBOX_ID',
  'INSTAGRAM_INBOX_USERNAME',
  'INSTAGRAM_INBOX_TOKEN',
  'INSTAGRAM_WEBHOOK_SECRET',
  'INSTAGRAM_VERIFY_TOKEN',
] as const
const google = ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'FEATFOLK_SOCIAL_KEY'] as const
type Key = (typeof login)[number] | (typeof inbox)[number] | (typeof google)[number]
const any = (env: NodeJS.ProcessEnv, keys: readonly Key[]) => keys.some((key) => env[key] !== undefined)
export function hasSocialSettings(env: NodeJS.ProcessEnv) {
  return any(env, login) || any(env, inbox) || any(env, google)
}

/** Google allows an HTTP return on localhost. Instagram and signed messages need a public HTTPS site. */
export function localSocial(env: NodeJS.ProcessEnv, port: number): SocialServices | undefined {
  if (any(env, login) || any(env, inbox))
    throw new Error('Use NODE_ENV=production for Instagram settings. They need a public HTTPS site.')
  return any(env, google) ? socialSettings(env, 'http://localhost:' + port) : undefined
}

/** Each method is independent. Never turn a missing production credential into a simulation. */
export function socialSettings(env: NodeJS.ProcessEnv, origin: string): SocialServices {
  const config: SocialServices = {}
  const reserved = new Set(
    [env.FEATFOLK_MAIL_KEY, env.RESEND_API_KEY, env.RAZORPAY_KEY_SECRET, env.RAZORPAY_WEBHOOK_SECRET]
      .filter((s): s is string => !!s)
      .map((s) => s.toLowerCase()),
  )
  function read(key: Key, pattern: RegExp, privateField = false) {
    const value = env[key]
    if (!value || !pattern.test(value)) throw new Error('Set a valid ' + key + '.')
    if (privateField) {
      const normalized = value.toLowerCase()
      // Some Meta setups sign notifications with the same app secret used for authorization.
      const appKey = key === 'INSTAGRAM_WEBHOOK_SECRET' && value === env.INSTAGRAM_CLIENT_SECRET
      if (!appKey && reserved.has(normalized)) throw new Error('Use an independent secret for ' + key + '.')
      reserved.add(normalized)
    }
    return value
  }
  const numeric = /^[1-9]\d{0,24}$/
  const secret = /^[!-~]{16,1024}$/
  const callback = origin + '/api/v1/me/social/return/'
  if (any(env, login)) {
    config.instagram = instagramClient({
      clientId: read('INSTAGRAM_CLIENT_ID', numeric),
      clientSecret: read('INSTAGRAM_CLIENT_SECRET', secret, true),
      redirectUri: callback + 'instagram',
    })
  }
  if (any(env, inbox)) {
    config.dm = instagramInbox({
      accountId: read('INSTAGRAM_INBOX_ID', numeric),
      username: read('INSTAGRAM_INBOX_USERNAME', /^[a-z0-9._]{1,30}$/i),
      token: read('INSTAGRAM_INBOX_TOKEN', /^[!-~]{16,8192}$/, true),
      appSecret: read('INSTAGRAM_WEBHOOK_SECRET', secret, true),
      verifyToken: read('INSTAGRAM_VERIFY_TOKEN', secret, true),
    })
  }
  if (any(env, google)) {
    config.youtube = youtubeClient({
      clientId: read('YOUTUBE_CLIENT_ID', /^[a-zA-Z0-9_-]{3,200}\.apps\.googleusercontent\.com$/),
      clientSecret: read('YOUTUBE_CLIENT_SECRET', secret, true),
      redirectUri: callback + 'youtube',
    })
    const hex = read('FEATFOLK_SOCIAL_KEY', /^[a-f0-9]{64}$/i, true)
    if (new Set(hex.toLowerCase()).size < 8) throw new Error('Use a random FEATFOLK_SOCIAL_KEY.')
    config.key = Buffer.from(hex, 'hex')
  }
  return config
}
