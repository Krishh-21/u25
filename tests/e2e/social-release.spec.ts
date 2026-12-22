import { createHmac, randomBytes } from 'node:crypto'
import { expect, type BrowserContext, type Page } from '@playwright/test'
import { test as base, consent, enrol, isolate, launchService, type Launch } from './launch.ts'
import { button, field, state } from './setup.ts'
import { audit, noOverflow, settled } from './accessibility.ts'
import { secret } from '../launch-fixture.ts'
import { socialSettings } from '../../server/social/config.ts'
import type { Candidate } from '../../server/social/types.ts'

// Only these fixtures replace provider communication. All client requests, cookies, redirects,
// signatures, storage, visibility and erasure run against an isolated HTTPS Featfolk instance.
const inboxId = '13921346'
const signingKey = secret()
const handle = '@illustrated.test'
const instagram: Candidate = {
  subject: '230001',
  accountId: '240001',
  label: handle,
  provider: 'instagram',
  url: 'https://www.instagram.com/illustrated.test/',
  audience: 123456,
}
const channels: Candidate[] = ['Studio illustration', 'Portrait workshop'].map((label, i) => {
  const subject = 'UC' + String(i).repeat(22)
  return {
    provider: 'youtube',
    label,
    subject,
    url: 'https://www.youtube.com/channel/' + subject,
    ...(i && { audience: 234560 }),
  }
})
const evidence = { revokes: 0 }
function service(origin: string) {
  const client = socialSettings(
    {
      INSTAGRAM_CLIENT_ID: '138351',
      INSTAGRAM_CLIENT_SECRET: secret(),
      INSTAGRAM_INBOX_ID: inboxId,
      INSTAGRAM_INBOX_USERNAME: 'test.inbox',
      INSTAGRAM_INBOX_TOKEN: secret(),
      INSTAGRAM_WEBHOOK_SECRET: signingKey,
      INSTAGRAM_VERIFY_TOKEN: secret(),
      YOUTUBE_CLIENT_ID: '1122-browser.apps.googleusercontent.com',
      YOUTUBE_CLIENT_SECRET: secret(),
      FEATFOLK_SOCIAL_KEY: randomBytes(32).toString('hex'),
    },
    origin,
  )
  return {
    instagram: { ...client.instagram!, exchange: async () => ({ accounts: [instagram] }) },
    dm: {
      ...client.dm!,
      sender: async (subject: string) => ({
        ...instagram,
        accountId: undefined,
        subject,
        label: subject === '1234' ? handle : '@other.test',
      }),
    },
    youtube: {
      ...client.youtube!,
      exchange: async () => ({ accounts: channels, credential: secret() }),
      valid: async () => true,
      revoke: async () => {
        evidence.revokes++
      },
    },
    key: client.key,
  }
}

const test = base.extend<{ site: Launch }>({
  site: async ({ browserName: _browser }, use) => {
    const site = await launchService(service)
    evidence.revokes = 0
    try {
      await use(site)
    } finally {
      await site.stop()
    }
  },
})
test.use({ ignoreHTTPSErrors: true, trace: 'off', screenshot: 'off', video: 'off' })
test.describe.configure({ timeout: 90000 })

async function redirects(context: BrowserContext, site: Launch) {
  const guard = await isolate(context, site)
  const results: string[] = []
  const reply = { deny: false }
  await context.route(
    (url) => url.hostname === 'www.instagram.com' || url.hostname === 'accounts.google.com',
    (route) => {
      const path = new URL(route.request().url())
      const google = path.hostname === 'accounts.google.com'
      const name = google ? 'youtube' : 'instagram'
      const query = path.searchParams
      const callback = site.origin + '/api/v1/me/social/return/' + name
      if (
        path.protocol !== 'https:' ||
        path.pathname !== (google ? '/o/oauth2/v2/auth' : '/oauth/authorize') ||
        query.get('redirect_uri') !== callback ||
        !query.has('state')
      ) {
        guard.errors.push('Incorrect provider handoff')
        return route.abort()
      }
      if (
        google &&
        (!query.has('code_challenge') ||
          query.get('scope') !== 'https://www.googleapis.com/auth/youtube.readonly')
      )
        guard.errors.push('Incorrect channel consent')
      results.push(name)
      const url = new URL(callback)
      url.searchParams.set('state', query.get('state')!)
      if (reply.deny) url.searchParams.set('error', 'access_denied')
      else url.searchParams.set('code', secret())
      // A mock consent document exercises a real top-level cross-site navigation in all engines.
      const target = url.href.replaceAll('&', '&amp;')
      return route.fulfill({
        contentType: 'text/html',
        headers: { 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
        body: '<!doctype html><title>Isolated consent</title><a href="' + target + '">Return to Featfolk</a>',
      })
    },
  )
  return { guard, results, reply }
}
async function expectTitle(page: Page, name: string) {
  await expect(page.getByRole('heading', { name, level: 1, exact: true })).toBeVisible()
  await settled(page)
  await noOverflow(page)
}

test('secure cross-site returns reach review, denial never attaches and Google removal survives a restart', async ({
  page,
  site,
}) => {
  const { guard, results, reply } = await redirects(page.context(), site)
  await enrol(page, site, 'creator')
  await page.goto('/connect?via=instagram')
  await button(page, 'Is this safe?').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Continue with Instagram login' }).click()
  await page.getByRole('link', { name: 'Return to Featfolk' }).click()
  await expectTitle(page, 'Is this the right account?')
  await expect(page).toHaveURL(/\/connect\?via=review$/)
  expect((await state(page)).connections).toEqual([])
  await consent(page, /Show on my public profile/)
  await button(page, 'Connect account').click()
  await expectTitle(page, 'Connected')
  const before = await state(page)
  expect(before.connections).toMatchObject([
    { label: handle, method: 'instagram', practice: false, visible: true },
  ])
  await page.goto('/p/' + before.me!.handle)
  const section = page.getByRole('list', { name: 'Linked social accounts' })
  await section.locator('summary').click()
  await expect(section).toContainText('1,23,456')
  await expect(section.getByRole('link', { name: /Open on Instagram/ })).toHaveAttribute(
    'href',
    instagram.url!,
  )
  await audit(page)
  await page.goto('/connect?via=youtube')
  await expectTitle(page, 'Connect YouTube')
  reply.deny = true
  await button(page, 'Continue with Google').click()
  await page.getByRole('link', { name: 'Return to Featfolk' }).click()
  await expect(page.getByText(/stopped before finishing/i)).toBeVisible()
  await expect(page).toHaveURL(/\/connect$/)
  expect((await state(page)).connections).toHaveLength(1)
  reply.deny = false
  await page.getByRole('link', { name: 'YouTube', exact: true }).click()
  await page.setViewportSize({ width: 360, height: 820 })
  await expectTitle(page, 'Connect YouTube')
  await audit(page)
  const googleButton = button(page, 'Continue with Google')
  await expect
    .poll(() =>
      googleButton
        .locator('img')
        .evaluate(
          (el) =>
            el instanceof HTMLImageElement &&
            el.complete &&
            el.naturalWidth > 0 &&
            new URL(el.src).origin === location.origin,
        ),
    )
    .toBe(true)
  await expect(googleButton).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await googleButton.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(googleButton).toBeFocused()
  await googleButton.press('Enter')
  await page.getByRole('link', { name: 'Return to Featfolk' }).click()
  await expectTitle(page, 'Which channel?')
  await page.getByRole('radio', { name: /Portrait workshop/ }).click()
  await button(page, 'Review this channel').click()
  await expectTitle(page, 'Is this the right account?')
  await expect(page.getByRole('checkbox', { name: /Show on my public profile/ })).not.toBeChecked()
  await button(page, 'Connect account').click()
  await expectTitle(page, 'Connected')
  const choice = await state(page)
  expect(choice.connections?.[1]).toMatchObject({
    method: 'youtube',
    label: channels[1].label,
    visible: false,
    practice: false,
  })
  expect(results).toEqual(['instagram', 'youtube', 'youtube'])
  await page.goto('about:blank')
  await site.restart(choice.site!.policyVersion)
  await page.goto('/settings')
  await button(page, 'Disconnect Portrait workshop').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click()
  await expect(button(page, 'Disconnect Portrait workshop')).toHaveCount(0)
  expect((await state(page)).connections).toHaveLength(1)
  expect(evidence.revokes).toBe(1)
  expect(guard.errors).toEqual([])
})

test('only a signed message from the named account advances verification, even on a narrow phone', async ({
  page,
  site,
}) => {
  const guard = await isolate(page.context(), site)
  await enrol(page, site, 'brand')
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/connect?via=dm')
  await field(page, 'Username or profile link').fill(handle)
  await button(page, 'Get my code').click()
  await expectTitle(page, 'Send this code on Instagram')
  await expect(page.getByRole('link', { name: /Open @test.inbox on Instagram/ })).toHaveAttribute(
    'href',
    'https://ig.me/m/test.inbox',
  )
  await expect(button(page, 'Send practice message')).toHaveCount(0)
  await audit(page)
  const pending = await page.request.post('/api/v1/me/social/pending', { headers: { 'X-Featfolk': '1' } })
  const { code } = (await pending.json()).data
  expect(/^FF-[A-F0-9]{16}$/.test(code)).toBe(true)
  const deliver = async (sender: string) => {
    const raw = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: inboxId,
          messaging: [
            {
              sender: { id: sender },
              recipient: { id: inboxId },
              timestamp: Date.now(),
              message: { mid: secret(), text: code },
            },
          ],
        },
      ],
    })
    const response = await page.request.post('/api/v1/webhooks/instagram', {
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': 'sha256=' + createHmac('sha256', signingKey).update(raw).digest('hex'),
      },
      data: raw,
    })
    expect(response.status()).toBe(200)
  }
  await deliver('4556')
  await consent(page, /I’ve sent the code/)
  await button(page, 'Verify code').click()
  await expect(page.getByText(/haven’t seen your message/i)).toBeVisible()
  expect((await state(page)).connections).toEqual([])
  await deliver('1234')
  await page.reload()
  await expect(page.getByText('We’ve got your message.')).toBeVisible()
  await button(page, 'Verify code').click()
  await expectTitle(page, 'Is this the right account?')
  await consent(page, /Show on my public profile/)
  await button(page, 'Connect account').click()
  await expectTitle(page, 'Connected')
  expect((await state(page)).connections).toMatchObject([
    { method: 'dm', label: handle, practice: false, visible: true },
  ])
  await page.goto('about:blank')
  await site.restart('new-link-policy')
  await page.goto('/settings')
  const gate = page.getByRole('dialog', { name: 'Our terms have changed' })
  const group = gate.getByRole('group', { name: 'Your linked accounts' })
  await expect(group).toBeVisible()
  const hide = group.getByRole('button', { name: 'Hide ' + handle + ' from my profile' })
  await hide.press('Enter')
  await expect(group.getByRole('status')).toBeFocused()
  const hidden = await state(page)
  expect(hidden.connections?.[0].visible).toBe(false)
  expect(hidden.termsAccepted).toBe(false)
  expect(hidden.me?.socials).toBeUndefined()
  const rejected = await page.request.post('/api/v1/me/social/visibility', {
    headers: { 'X-Featfolk': '1' },
    data: { id: hidden.connections![0].id, visible: true },
  })
  expect(rejected.status()).toBe(403)
  const disconnect = group.getByRole('button', { name: 'Disconnect ' + handle })
  await disconnect.press('Enter')
  await expect(group.getByText('Disconnect ' + handle + '?', { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(disconnect).toBeFocused()
  await disconnect.press('Enter')
  await audit(page)
  await noOverflow(page)
  const panel = gate.locator('div.gate-links')
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await group.getByRole('button', { name: 'Yes, disconnect' }).press('Enter')
  await expect(group.getByRole('status')).toHaveText(handle + ' is disconnected.')
  await expect(gate).toBeVisible()
  expect((await state(page)).termsAccepted).toBe(false)
  expect((await state(page)).connections).toEqual([])
  expect(guard.errors).toEqual([])
})
