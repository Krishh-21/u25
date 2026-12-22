import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { isIP } from 'node:net'
import { fileURLToPath } from 'node:url'
import { safeWal } from '../db/store.ts'
import type { LaunchSite } from '../../shared/contracts.ts'
import type { Configuration } from '../app.ts'
import { emailAddress, resend } from '../people/mail.ts'
import { razorpay } from '../payments/razorpay.ts'
import { hasSocialSettings, socialSettings } from '../social/config.ts'

export const projectRoot = fileURLToPath(new URL('../..', import.meta.url))
export type ProxyMode = 'loopback' | 'container' | 'render'

export function requireRuntime(node = process.versions.node, sqlite = process.versions.sqlite) {
  const [major, minor] = node.split('.').map(Number)
  if (major !== 24 || minor < 15 || !safeWal(sqlite))
    throw new Error('Use the pinned Node 24 release with SQLite 3.51.3 or later for production.')
}

function physical(file: string) {
  const tail: string[] = []
  let root = resolve(file)
  while (!existsSync(root) && root !== dirname(root)) {
    tail.unshift(basename(root))
    root = dirname(root)
  }
  return resolve(realpathSync.native(root), ...tail)
}

function inside(directory: string, file: string) {
  const path = relative(directory, file)
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

export function privatePath(root: string, file: string) {
  if (!isAbsolute(file) || !basename(file)) throw new Error('Choose an absolute database or backup path.')
  const target = physical(file)
  for (const name of ['web', 'dist', 'shared', 'node_modules']) {
    if (inside(physical(resolve(root, name)), target))
      throw new Error('Keep databases and backups outside served directories.')
  }
  return resolve(file)
}

function setting(env: NodeJS.ProcessEnv, key: string, valid: (value: string) => boolean) {
  const value = env[key]
  if (!value || !valid(value) || value !== value.trim() || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)) {
    throw new Error('Set a valid ' + key + '.')
  }
  return value
}

export function siteOrigin(value: string | undefined) {
  const failure = new Error('PUBLIC_ORIGIN must be a single public HTTPS origin.')
  if (!value || !URL.canParse(value)) throw failure
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    ![url.origin, url.origin + '/'].includes(value) ||
    !url.hostname.includes('.') ||
    isIP(url.hostname) ||
    url.hostname.endsWith('.localhost') ||
    url.hostname.endsWith('.') ||
    url.hostname.endsWith('.local')
  )
    throw failure
  return url.origin
}

export function toggle(env: NodeJS.ProcessEnv, key: string) {
  if (env[key] === undefined) return false
  return setting(env, key, (v) => v === '0' || v === '1') === '1'
}

export function proxyMode(env: NodeJS.ProcessEnv): ProxyMode {
  const proxy = env.FEATFOLK_PROXY ?? 'loopback'
  if (proxy === 'loopback' || proxy === 'container' || (proxy === 'render' && env.RENDER === 'true'))
    return proxy
  throw new Error('Choose the correct FEATFOLK_PROXY for this host.')
}

export function launchConfig(env: NodeJS.ProcessEnv): NonNullable<Configuration['launch']> {
  const address = (s: string) => emailAddress.safeParse(s).success
  const operator = setting(env, 'FEATFOLK_OPERATOR', (v) => v.length >= 2 && v.length <= 120)
  const supportEmail = setting(env, 'FEATFOLK_SUPPORT_EMAIL', address)
  const from = setting(env, 'FEATFOLK_MAIL_FROM', address)
  const apiKey = setting(env, 'RESEND_API_KEY', (v) => /^re_[A-Za-z0-9_-]{20,160}$/.test(v))
  const key = setting(
    env,
    'FEATFOLK_MAIL_KEY',
    (v) => /^[a-f0-9]{64}$/i.test(v) && new Set(v.toLowerCase()).size >= 8,
  )
  const policyVersion =
    env.FEATFOLK_POLICY_VERSION === undefined
      ? '2026-12-22.3'
      : setting(env, 'FEATFOLK_POLICY_VERSION', (v) => /^[A-Za-z0-9._-]{1,64}$/.test(v))
  const mail = { key: Buffer.from(key, 'hex'), send: resend({ apiKey, from, operator, supportEmail }) }
  const payments = env.FEATFOLK_PAYMENTS ?? 'off'
  if (!['off', 'test', 'live'].includes(payments))
    throw new Error('Choose off, test or live for FEATFOLK_PAYMENTS.')
  const site: LaunchSite = {
    operator,
    supportEmail,
    policyVersion,
    payments: payments as LaunchSite['payments'],
  }
  const social = hasSocialSettings(env) ? socialSettings(env, siteOrigin(env.PUBLIC_ORIGIN)) : undefined
  if (payments === 'off') return { site, mail, social }
  const keyId = setting(
    env,
    'RAZORPAY_KEY_ID',
    (v) => v.startsWith('rzp_' + payments + '_') && /^[A-Za-z0-9_-]{15,100}$/.test(v),
  )
  const valid = (v: string) => /^\S{16,200}$/.test(v)
  const keySecret = setting(env, 'RAZORPAY_KEY_SECRET', valid)
  const webhookSecret = setting(env, 'RAZORPAY_WEBHOOK_SECRET', valid)
  if (new Set([key, keyId, apiKey, keySecret, webhookSecret]).size !== 5)
    throw new Error('Supply independent credentials.')
  if (payments === 'live' && !toggle(env, 'FEATFOLK_ROUTE_ACTIVE'))
    throw new Error('Set FEATFOLK_ROUTE_ACTIVE only after confirming Route activation.')
  return {
    site,
    mail,
    social,
    gateway: razorpay({
      keyId,
      keySecret,
      webhookSecret,
      mode: payments === 'test' ? 'test' : 'live',
      returnOrigin: siteOrigin(env.PUBLIC_ORIGIN),
    }),
  }
}
