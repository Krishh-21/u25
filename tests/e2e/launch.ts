import { test as base, expect } from '@playwright/test'
import type { Page, BrowserContext } from '@playwright/test'
import { mkdtempDisposableSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { start, settings } from '../../server/runtime.ts'
import { runOperation } from '../../server/db/commands.ts'
import { mailHarness, checkoutHarness, productionInputs, secret } from '../launch-fixture.ts'
import { localTls } from '../local-tls.ts'
import type { Role } from '../../shared/contracts.ts'
import { button, field } from './setup.ts'

import type { SocialServices } from '../../server/social/types.ts'

export async function launchService(connection?: (origin: string) => SocialServices) {
  const workspace = mkdtempDisposableSync(join(tmpdir(), 'featfolk-tls-'))
  let server: Awaited<ReturnType<typeof start>> | undefined
  const proxy = await localTls(workspace.path, () => {
    const address = server?.server.address()
    return address && typeof address !== 'string' ? address.port : undefined
  })
  const { messages, launch } = mailHarness()
  const payment = checkoutHarness()
  const storage = join(workspace.path, 'private', 'member.sqlite')
  const production = settings(productionInputs(storage), [], process.env.FEATFOLK_BROWSER_ROOT)
  const config = {
    ...production,
    initialize: true,
    port: 0,
    origin: proxy.origin,
    launch: {
      site: {
        ...production.launch!.site,
        supportEmail: 'international.membership.and.collaboration.support@example.test',
        payments: 'test' as const,
      },
      mail: launch.mail,
      gateway: payment.gateway,
      social: connection?.(proxy.origin),
    },
  }
  const stop = async () => {
    try {
      await proxy.stop()
      await server?.stop()
    } finally {
      workspace.remove()
    }
  }
  const restart = async (version: string) => {
    await server?.stop()
    config.launch.site.policyVersion = version
    server = await start(config)
  }
  try {
    server = await start(config)
  } catch (e) {
    await stop()
    throw e
  }
  const operation = (...args: string[]) => runOperation(config, args)
  const mailCode = async (email: string, purpose: 'signup' | 'reset') => {
    const received = () => messages.findLast((item) => item.email === email && item.kind === purpose)?.code
    await expect.poll(() => Boolean(received())).toBe(true)
    return received()!
  }
  return { origin: proxy.origin, stop, restart, mailCode, operation, payment }
}
export type Launch = Awaited<ReturnType<typeof launchService>>
export const test = base.extend<{ site: Launch }>({
  // Otherwise each new connection raises a certificate error for Chromium to retry past, and it sometimes gave up on
  // the stylesheet. Accept the short-lived test certificate before the first request.
  launchOptions: [
    async ({ browserName }, use) => {
      await use(browserName === 'chromium' ? { args: ['--ignore-certificate-errors'] } : {})
    },
    { scope: 'worker' },
  ],
  site: async ({ browserName: _engine }, use) => {
    const site = await launchService()
    try {
      await use(site)
    } finally {
      await site.stop()
    }
  },
  baseURL: async ({ site }, use) => {
    await use(site.origin)
  },
})

export async function isolate(context: BrowserContext, site: Launch) {
  const errors: string[] = []
  const external: string[] = []
  context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.name)))
  context.on('response', (r) => {
    if (r.status() >= 500) errors.push('HTTP ' + r.status() + ' ' + r.url().replace(site.origin, ''))
  })
  // Never let a release test navigate to a provider or submit an address to one.
  await context.route('**/*', async (route) => {
    const url = route.request().url()
    if (url.startsWith(site.origin + '/')) return route.continue()
    if (url === site.payment.url) {
      external.push('checkout')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>Isolated test checkout</title><h1>Isolated test checkout</h1>',
      })
    }
    errors.push('Unexpected external request')
    return route.abort()
  })
  return { errors, external }
}

export function consent(page: Page, name: RegExp) {
  return page
    .locator('label')
    .filter({ has: page.getByRole('checkbox', { name }) })
    .click()
}
export async function enrol(page: Page, site: Launch, role: Role) {
  const brand = role === 'brand'
  const name = brand ? 'Test studio' : 'Test illustrator'
  const email = role + '@example.test'
  const password = secret()
  await page.goto('/' + role + '/signup')
  await field(page, 'Email').fill(email)
  await button(page, 'Email me a code').click()
  await field(page, 'Eight-digit code').fill(await site.mailCode(email, 'signup'))
  await field(page, brand ? 'Brand name' : 'Your name').fill(name)
  await field(page, 'Password').fill(password)
  await consent(page, /18 or older/)
  await consent(page, /I accept the terms/)
  await button(page, 'Create account').click()
  await field(page, 'One line about what you do').fill(
    brand ? 'Books and stationery' : 'Illustrated book covers',
  )
  await field(page, 'City').fill(brand ? 'Singapore' : 'Chennai')
  await field(page, 'Country').fill(brand ? 'Singapore' : 'India')
  await button(page, 'Continue').click()
  await page.getByRole('checkbox', { name: 'Illustration', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Tamil', exact: true }).click()
  await button(page, 'Continue').click()
  await button(page, 'Continue').click()
  await button(page, 'Publish profile').click()
  await expect(page).toHaveURL(/\/workspace$/)
  return { role, password, email, name }
}

export async function login(page: Page, credentials: { role: Role; email: string; password: string }) {
  await page.goto('/' + credentials.role + '/login')
  await field(page, 'Email').fill(credentials.email)
  await field(page, 'Password').fill(credentials.password)
  await button(page, 'Log in').click()
}
