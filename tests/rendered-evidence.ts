import { chromium, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempDisposableSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { settings, start } from '../server/runtime.ts'
import { rehearsalInbox, rehearsalSite } from './rehearsal-inbox.ts'
import type { Snapshot } from '../shared/contracts.ts'

const folder = 'docs/engineering/screens'
const api = '/api/v1/'
const headers = { 'X-Featfolk': '1' }
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch()

async function exercise(mode: boolean | 'rehearsal', fn: (page: Page) => Promise<void>) {
  const launch =
    mode === 'rehearsal'
      ? { site: rehearsalSite, mail: { key: randomBytes(32), send: rehearsalInbox().send } }
      : undefined
  const service = await start({
    ...settings({}, []),
    launch,
    demo: mode === true,
    port: 0,
    database: ':memory:',
  })
  try {
    const address = service.server.address()
    if (!address || typeof address === 'string') throw new Error('Missing browser address.')
    const page = await browser.newPage({
      baseURL: 'http://127.0.0.1:' + address.port,
      reducedMotion: 'reduce',
      timezoneId: 'Asia/Kolkata',
      locale: 'en-IN',
      viewport: { width: 390, height: 844 },
    })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      await fn(page)
      expect(errors).toEqual([])
    } finally {
      await page.close()
    }
  } finally {
    await service.stop()
  }
}

async function capture(page: Page, file: string) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      Array.from(document.images)
        .filter((img) => img.getBoundingClientRect().top < innerHeight && img.clientWidth > 0)
        .map((img) => img.decode()),
    )
  })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    file,
  ).toBeLessThanOrEqual(1)
  await page.screenshot({ path: join(folder, file + '.png'), animations: 'disabled', fullPage: false })
}

async function visit(page: Page, url: string, width: number, height: number, file: string) {
  await page.setViewportSize({ width, height })
  await page.goto(url)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await capture(page, file)
}

try {
  await exercise(true, async (page) => {
    for (const [width, height] of [
      [360, 800],
      [390, 844],
      [768, 1024],
      [1366, 768],
      [1440, 900],
    ]) {
      await visit(page, '/', width, height, 'home-' + width)
      await expect(page.getByRole('link', { name: 'Browse creators', exact: true }).first()).toBeInViewport({
        ratio: 1,
      })
    }
    await visit(page, '/creators', 768, 1024, 'directory')
    await visit(page, '/p/tara', 1366, 768, 'portfolio')
    await visit(page, '/briefs', 1440, 900, 'briefs')
    await visit(page, '/inbox', 390, 844, 'permission')
    await expect(page).toHaveURL(/\/login\?next=/)
    const stateUrl = '**/api/v1/state'
    const unlock = Promise.withResolvers<void>()
    await page.route(
      stateUrl,
      async (route) => {
        await unlock.promise
        await route.abort('failed')
      },
      { times: 1 },
    )
    await page.goto('/creators')
    await expect(page.getByRole('status')).toContainText('Loading')
    await capture(page, 'loading')
    unlock.resolve()
    await expect(page.getByRole('alert')).toBeVisible()
    await capture(page, 'error')
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Creators' })).toBeVisible()
    const practice = await page.request.post(api + 'auth/demo', {
      headers,
      data: { profileId: 'sample_tara' },
    })
    expect(practice.ok()).toBe(true)
    const session: Snapshot = (await practice.json()).data
    const pending = session.collabs.find((c) => c.stage === 'pending')!
    await visit(page, '/inbox/' + pending.id, 1440, 900, 'negotiation')
    await expect(page.getByRole('button', { name: 'Counter', exact: true })).toBeVisible()
    await visit(page, '/propose/kabir', 390, 844, 'offer')
    const brand = await page.request.post(api + 'auth/demo', {
      headers,
      data: { profileId: 'sample_goodform' },
    })
    expect(brand.ok()).toBe(true)
    await visit(page, '/workspace', 1366, 768, 'brand')
  })
  await exercise(false, async (page) => {
    await visit(page, '/creators', 390, 844, 'empty')
    await expect(page.getByRole('heading', { name: 'No creators have published yet' })).toBeVisible()
    const created = await page.request.post(api + 'auth/register', {
      headers,
      data: {
        name: 'Rae',
        role: 'creator',
        email: 'rendered@example.test',
        password: randomBytes(18).toString('hex'),
      },
    })
    expect(created.ok()).toBe(true)
    const edited = await page.request.patch(api + 'me', {
      headers,
      data: {
        name: 'Rae and the Travelling Type Studio',
        city: 'Thiruvananthapuram',
        headline: 'Type, print and short films from the coast',
        categories: ['Design'],
        published: true,
      },
    })
    expect(edited.ok()).toBe(true)
    await page.request.post(api + 'auth/logout', { headers })
    await visit(page, '/p/rae', 360, 800, 'partial')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Travelling Type')
  })
  await exercise('rehearsal', async (page) => {
    await visit(page, '/', 1440, 900, 'new-site')
    await expect(page.getByRole('complementary', { name: 'Site notice' })).toBeVisible()
    await visit(page, '/creator/signup', 390, 844, 'signup')
    await expect(page.getByRole('button', { name: 'Email me a code' })).toBeVisible()
    await visit(page, '/brand/recover', 320, 800, 'recovery')
    await expect(page.getByRole('radio', { name: 'Use a saved code' })).toBeVisible()
    await visit(page, '/support', 768, 1024, 'support')
    await expect(page.getByRole('link', { name: 'Log in to open a case' })).toBeVisible()
  })
} finally {
  await browser.close()
}

// The pinned ECC validator is CommonJS. Keep upstream bytes intact in this ES module project.
const work = mkdtempDisposableSync(join(tmpdir(), 'featfolk-ecc-'))
try {
  const checker = join(work.path, 'check-evidence.cjs')
  copyFileSync('.agents/skills/frontend-design-direction/scripts/check-evidence.js', checker)
  execFileSync(process.execPath, [checker, 'docs/engineering/rendered-evidence.json'], { stdio: 'inherit' })
} finally {
  work.remove()
}
