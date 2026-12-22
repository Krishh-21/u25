import { randomBytes } from 'node:crypto'
import { createServer, type AddressInfo } from 'node:net'
import { test as base, expect } from '@playwright/test'
import { settings, start } from '../../server/runtime.ts'
import type { Candidate } from '../../server/social/types.ts'
import { secret } from '../launch-fixture.ts'
import { noOverflow, settled } from './accessibility.ts'
import { button, state } from './setup.ts'

// Real YouTube keys on the owner's own computer: plain HTTP, the localhost name and no site settings.
// Only Google itself is replaced. The browser, cookies, redirects and storage are real.
const channel: Candidate = {
  provider: 'youtube',
  label: 'Kitchen table films',
  subject: 'UC' + 'K'.repeat(22),
  url: 'https://www.youtube.com/channel/UC' + 'K'.repeat(22),
  audience: 4210,
}

async function freePort() {
  const holder = createServer()
  await new Promise<void>((done) => holder.listen(0, '127.0.0.1', done))
  const { port } = holder.address() as AddressInfo
  await new Promise((done) => holder.close(done))
  return port
}

const test = base.extend<{ port: number }>({
  port: async ({ browserName: _browser }, use) => {
    const port = await freePort()
    const config = settings(
      {
        FEATFOLK_DEMO: '1',
        PORT: String(port),
        YOUTUBE_CLIENT_ID: '1122-local.apps.googleusercontent.com',
        YOUTUBE_CLIENT_SECRET: secret(),
        FEATFOLK_SOCIAL_KEY: randomBytes(32).toString('hex'),
      },
      [],
      process.env.FEATFOLK_BROWSER_ROOT,
    )
    const youtube = {
      ...config.social!.youtube!,
      exchange: async () => ({ accounts: [channel], credential: secret() }),
      valid: async () => true,
      revoke: async () => {},
    }
    const service = await start({ ...config, database: ':memory:', social: { ...config.social, youtube } })
    try {
      await use(port)
    } finally {
      await service.stop()
    }
  },
  baseURL: async ({ port }, use) => {
    await use('http://localhost:' + port)
  },
})

test('a creator keeps their session through Google and back on their own computer', async ({
  page,
  port,
  baseURL,
}) => {
  const problems: string[] = []
  const returnTo = baseURL + '/api/v1/me/social/return/youtube'
  page.on('pageerror', (error) => problems.push(error.message))
  await page.context().route(
    (url) => url.origin !== baseURL && url.origin !== 'http://127.0.0.1:' + port,
    (route) => {
      const url = new URL(route.request().url())
      if (url.origin + url.pathname !== 'https://accounts.google.com/o/oauth2/v2/auth') {
        problems.push('Unexpected request to ' + url.hostname)
        return route.abort()
      }
      expect.soft(url.searchParams.get('redirect_uri')).toBe(returnTo)
      const back = new URL(returnTo)
      back.searchParams.set('state', url.searchParams.get('state')!)
      back.searchParams.set('code', secret())
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<!doctype html><title>Isolated consent</title><a href="' +
          back.href.replaceAll('&', '&amp;') +
          '">Return to Featfolk</a>',
      })
    },
  )

  // The numeric address would lose the session on the way back, so the app moves to the name Google returns to.
  await page.goto('http://127.0.0.1:' + port + '/connect')
  await expect(page).toHaveURL(baseURL + '/connect')
  const joined = await page.request.post('/api/v1/auth/register', {
    headers: { 'X-Featfolk': '1' },
    data: { name: 'Local Maker', email: 'maker@example.test', password: secret(), role: 'creator' },
  })
  expect(joined.status()).toBe(201)

  await page.goto('/connect?via=youtube')
  await settled(page)
  await expect(page.getByText('Practice mode')).toHaveCount(0)
  await button(page, 'Continue with Google').click()
  await page.getByRole('link', { name: 'Return to Featfolk' }).click()
  await expect(
    page.getByRole('heading', { name: 'Is this the right account?', level: 1, exact: true }),
  ).toBeVisible()
  await noOverflow(page)
  expect((await state(page)).connections).toEqual([])
  await button(page, 'Connect account').click()
  await expect(page.getByRole('heading', { name: 'Connected', level: 1, exact: true })).toBeVisible()
  expect((await state(page)).connections).toMatchObject([
    { label: channel.label, method: 'youtube', practice: false, visible: false, audience: 4210 },
  ])

  // The same site keeps shared sample accounts, which only practise.
  await page.request.post('/api/v1/auth/logout', { headers: { 'X-Featfolk': '1' }, data: {} })
  await page.goto('/connect?via=youtube')
  await expect(page.getByRole('heading', { name: 'Use your own Featfolk account' })).toBeVisible()
  await settled(page)
  await noOverflow(page)
  await page.locator('.connect-gate li button').first().click()
  await button(page, 'Continue with a practice channel').click()
  await expect(page.getByText('Practice mode')).toBeVisible()
  expect(problems).toEqual([])
})
