import type { Page } from '@playwright/test'
import { test, expect, button, field, signInSample, state } from './setup.ts'
import { audit, noOverflow, settled } from './accessibility.ts'

const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
async function screen(page: Page, title: string, axe = false) {
  await expect(page.getByRole('heading', { name: title, level: 1, exact: true })).toBeVisible()
  await settled(page)
  await noOverflow(page)
  if (axe) await audit(page)
}

async function check(page: Page, name: RegExp) {
  const checkbox = page.getByRole('checkbox', { name })
  await page.locator('label').filter({ has: checkbox }).click()
}

async function guard(page: Page) {
  const host = new URL(page.url()).origin
  const external: string[] = []
  await page.context().route('**/*', (route) => {
    if (
      route
        .request()
        .url()
        .startsWith(host + '/')
    )
      return route.continue()
    external.push(new URL(route.request().url()).hostname)
    return route.abort()
  })
  return external
}

test('a phone visitor can read about Instagram, try a DM, resume, opt in, and take it down', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/connect')
  const external = await guard(page)
  await screen(page, 'Connect your Instagram or YouTube', true)
  await link(page, 'Instagram').click()
  await screen(page, 'Connect Instagram')
  await page.getByRole('button', { name: /Practice creator/i }).click()
  const safety = button(page, 'Is this safe?')
  await expect(safety).toBeVisible()
  await screen(page, 'Connect Instagram', true)
  await safety.click()
  const dialog = page.getByRole('dialog', { name: 'Is Instagram login safe?' })
  await expect(dialog).toBeVisible()
  await noOverflow(page)
  await audit(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(safety).toBeFocused()
  await link(page, 'Continue with a DM').click()
  await screen(page, 'What’s your Instagram username?', true)
  const input = field(page, 'Username or profile link')
  await input.fill('https://www.instagram.com/Tiny.Draws/?ref=practice')
  await button(page, 'Get my code').click()
  await screen(page, 'Send this code on Instagram', true)
  const message = page.getByRole('region', { name: 'Your message' })
  await expect(message).toContainText('@tiny.draws')
  await expect(message).toContainText('@featfolk_practice')
  await expect(button(page, 'Copy code')).toBeVisible()
  expect(
    await page.evaluate(
      () =>
        !/TRY-[A-F0-9]+|tiny\.draws/i.test(
          [location.href, JSON.stringify(localStorage), JSON.stringify(sessionStorage)].join(),
        ),
    ),
  ).toBe(true)
  await button(page, 'Verify code').click()
  await expect(page.getByText(/send the message first/i)).toBeVisible()
  await page.reload()
  await screen(page, 'Send this code on Instagram')
  await button(page, 'Send practice message').click()
  await expect(page.getByRole('checkbox', { name: /I’ve sent the code/ })).toBeChecked()
  await button(page, 'Verify code').click()
  await screen(page, 'Is this the right account?', true)
  const visible = page.getByRole('checkbox', { name: /Show on my public profile/ })
  await expect(visible).not.toBeChecked()
  await check(page, /Show on my public profile/)
  await button(page, 'Connect account').click()
  await screen(page, 'Connected', true)
  const { connections, me } = await state(page)
  expect(connections).toMatchObject([{ label: '@tiny.draws', practice: true, visible: true, method: 'dm' }])
  const context = await browser.newContext({
    baseURL,
    reducedMotion: 'reduce',
    viewport: { width: 320, height: 710 },
  })
  const guest = await context.newPage()
  try {
    await guest.goto('/p/' + me!.handle)
    const badge = guest.getByRole('list', { name: 'Linked social accounts' })
    await expect(badge).toContainText('@tiny.draws')
    await expect(badge).toContainText('Practice')
    await badge.locator('summary').click()
    await expect(badge).toContainText('Nothing was checked')
    await expect(badge.getByRole('link')).toHaveCount(0)
    await noOverflow(guest)
    await audit(guest)
    await page.goto('/settings')
    await check(page, /Show @tiny\.draws on my profile/)
    await expect.poll(async () => (await state(page)).connections?.[0].visible).toBe(false)
    // The separate visitor stays on the same profile. Changing focus or reloading would mask stale badges.
    await expect(guest.getByText('@tiny.draws')).toHaveCount(0, { timeout: 15000 })
    await button(page, 'Disconnect @tiny.draws').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click()
    await expect(button(page, 'Disconnect @tiny.draws')).toHaveCount(0)
    expect((await state(page)).connections).toEqual([])
    expect(external).toEqual([])
  } finally {
    await context.close()
  }
})

test('a brand can connect privately by Instagram login and choose a practice YouTube channel', async ({
  page,
}) => {
  await signInSample(page, 'brand', /Goodform Studio/)
  const external = await guard(page)
  await link(page, 'Connect an account').click()
  await link(page, 'Instagram').click()
  await button(page, 'Is this safe?').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Continue with a practice login' }).click()
  await screen(page, 'Is this the right account?')
  await button(page, 'Connect account').click()
  await screen(page, 'Connected')
  await link(page, 'YouTube').click()
  await screen(page, 'Connect YouTube', true)
  await button(page, 'Continue with a practice channel').click()
  await screen(page, 'Which channel?', true)
  const channels = page.getByRole('radio')
  await expect(channels).toHaveCount(2)
  await channels.nth(1).click()
  await button(page, 'Review this channel').click()
  await screen(page, 'Is this the right account?')
  await link(page, 'Back').click()
  await expect(channels.nth(1)).toBeChecked()
  await button(page, 'Review this channel').click()
  await button(page, 'Connect account').click()
  await screen(page, 'Connected')
  const { connections, me } = await state(page)
  expect(connections).toMatchObject([
    { method: 'instagram', visible: false },
    { provider: 'youtube', visible: false, label: expect.stringMatching(/^Practice shorts/) },
  ])
  expect(me?.socials).toBeUndefined()
  await page.goto('/workspace')
  await expect(link(page, 'Manage')).toBeVisible()
  await page.goto('/settings')
  await noOverflow(page)
  await audit(page)
  expect(external).toEqual([])
})

test('mobile switching, cancelling and an untrusted return never publish an account', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await signInSample(page, 'creator', /Tara Mehta/)
  await page.goto('/connect?via=dm')
  await screen(page, 'What’s your Instagram username?')
  const name = field(page, 'Username or profile link')
  await name.fill('@' + 'a'.repeat(30))
  await link(page, 'Use Instagram login instead').click()
  await screen(page, 'Connect Instagram')
  await link(page, 'Continue with a DM').click()
  await expect(name).toHaveValue('@' + 'a'.repeat(30))
  await button(page, 'Get my code').click()
  await screen(page, 'Send this code on Instagram')
  await button(page, 'Cancel this check').click()
  await screen(page, 'Connect Instagram')
  await page.goto('/connect?result=review&code=invalid&state=invalid')
  await expect(page).toHaveURL(/\/connect$/)
  await expect(page.getByText(/couldn’t find that check/i)).toBeVisible()
  expect((await state(page)).connections).toEqual([])
})

test('changing the member clears a pending code and discards the old draft between tabs', async ({
  page,
  context,
}) => {
  await signInSample(page, 'creator', /Tara Mehta/)
  await page.goto('/connect?via=dm')
  await field(page, 'Username or profile link').fill('@practice.draws')
  await button(page, 'Get my code').click()
  await screen(page, 'Send this code on Instagram')
  const second = await context.newPage()
  await second.goto('/connect')
  await second.evaluate(async () => {
    await fetch('/api/v1/auth/demo', {
      method: 'POST',
      headers: { 'X-Featfolk': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileId: 'sample_goodform' }),
    })
  })
  await second.close()
  await page.bringToFront()
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('region', { name: 'Your message' })).toBeHidden()
  await expect(page.getByText('@practice.draws')).toHaveCount(0)
  expect((await state(page)).me?.role).toBe('brand')
  await page.goto('/connect?via=dm')
  await expect(field(page, 'Username or profile link')).toHaveValue('')
})
