import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import { productionInputs, secret, mailHarness } from './launch-fixture.ts'
import { launchConfig } from '../server/launch/config.ts'
import { settings } from '../server/runtime.ts'
import { createApp } from '../server/app.ts'
import { optionsFor } from '../server/social/attempts.ts'

const env = productionInputs(join(tmpdir(), 'never-created.sqlite'))
const instagram = { INSTAGRAM_CLIENT_ID: '11123334', INSTAGRAM_CLIENT_SECRET: secret() }
const inbox = {
  INSTAGRAM_INBOX_ID: '123456789',
  INSTAGRAM_INBOX_USERNAME: 'Studio.Inbox',
  INSTAGRAM_INBOX_TOKEN: secret(),
  INSTAGRAM_WEBHOOK_SECRET: secret(),
  INSTAGRAM_VERIFY_TOKEN: secret(),
}
const youtube = {
  YOUTUBE_CLIENT_ID: '1234-abc.apps.googleusercontent.com',
  YOUTUBE_CLIENT_SECRET: secret(),
  FEATFOLK_SOCIAL_KEY: randomBytes(32).toString('hex'),
}

it('derives exact callbacks and enables only the individually complete methods in the protected server', () => {
  expect(launchConfig(env).social).toBeUndefined()
  const auth = launchConfig({ ...env, ...instagram }).social!
  expect(optionsFor(false, auth)).toEqual({ practice: false, instagram: true, youtube: false })
  const youtubeOnly = launchConfig({ ...env, ...youtube }).social!
  expect(optionsFor(false, youtubeOnly)).toEqual({ practice: false, instagram: false, youtube: true })
  const services = launchConfig({ ...env, ...instagram, ...youtube, ...inbox }).social!
  const options = optionsFor(false, services)
  expect(options).toEqual({
    instagram: true,
    youtube: true,
    practice: false,
    dm: { handle: '@studio.inbox', url: 'https://ig.me/m/studio.inbox' },
  })
  for (const provider of ['instagram', 'youtube'] as const) {
    const url = new URL(services[provider]!.authorize(secret(), randomBytes(32).toString('base64url')))
    expect(url.searchParams.get('redirect_uri')).toBe(
      env.PUBLIC_ORIGIN + '/api/v1/me/social/return/' + provider,
    )
  }
  expect(services.key).toEqual(Buffer.from(youtube.FEATFOLK_SOCIAL_KEY, 'hex'))
  expect(JSON.stringify(options)).not.toContain(inbox.INSTAGRAM_INBOX_TOKEN)
  const { launch } = mailHarness()
  expect(() => createApp({ database: ':memory:', launch: { ...launch, social: services } })).toThrow(
    /Practice/,
  )
  expect(() => settings({ ...inbox }, [])).toThrow(/production/)
})

it('rejects partial, unsafe and reused credentials without copying the values into the error', () => {
  for (const methods of [instagram, inbox, youtube]) {
    for (const key of Object.keys(methods)) {
      expect(() => launchConfig({ ...env, ...methods, [key]: undefined })).toThrow(key)
    }
  }
  for (const patch of [
    { ...inbox, INSTAGRAM_INBOX_USERNAME: 'https://www.instagram.com/fake/' },
    { ...instagram, INSTAGRAM_CLIENT_ID: 'not an id' },
    { ...inbox, INSTAGRAM_VERIFY_TOKEN: inbox.INSTAGRAM_WEBHOOK_SECRET },
    { ...youtube, FEATFOLK_SOCIAL_KEY: env.FEATFOLK_MAIL_KEY.toUpperCase() },
    { ...youtube, FEATFOLK_SOCIAL_KEY: '0'.repeat(64) },
    { ...youtube, YOUTUBE_CLIENT_SECRET: env.RESEND_API_KEY },
    { ...instagram, ...youtube, YOUTUBE_CLIENT_SECRET: instagram.INSTAGRAM_CLIENT_SECRET },
    { ...inbox, INSTAGRAM_INBOX_TOKEN: ' token ' },
    { ...youtube, PUBLIC_ORIGIN: 'http://invalid.test' },
  ]) {
    const load = () => launchConfig({ ...env, ...patch })
    expect(load).toThrow()
    try {
      load()
    } catch (error) {
      expect(String(error)).not.toContain(env.RESEND_API_KEY)
    }
  }
})

it('avoids external network activity when only a local demo or a release configuration is constructed', () => {
  const network = vi.spyOn(globalThis, 'fetch')
  try {
    const { launch } = settings({ ...env, ...instagram, ...inbox, ...youtube }, [])
    expect(launch?.social?.dm).toBeDefined()
    const demo = createApp({ database: ':memory:', demo: true })
    demo.close()
    expect(network).not.toHaveBeenCalled()
  } finally {
    network.mockRestore()
  }
})
