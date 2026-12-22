import { test as base, expect } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { settings, start } from '../../server/runtime.ts'
import type { Snapshot } from '../../shared/contracts.ts'

// Each journey gets a real isolated in-memory database and random loopback port.
// No browser uses a running development process or a configured member database.
export const test = base.extend<{ rehearsal: boolean; guard: void }>({
  rehearsal: [true, { option: true }],
  baseURL: async ({ rehearsal }, use) => {
    const service = await start({
      ...settings({}, [], process.env.FEATFOLK_BROWSER_ROOT),
      port: 0,
      database: ':memory:',
      demo: rehearsal,
    })
    try {
      const address = service.server.address()
      if (!address || typeof address === 'string') throw new Error('No local address')
      await use('http://127.0.0.1:' + address.port)
    } finally {
      await service.stop()
    }
  },
  guard: [
    async ({ page }, use) => {
      const problems: string[] = []
      page.on('pageerror', (error) => problems.push(error.message))
      page.on('response', (response) => {
        if (response.status() >= 500 || (response.status() >= 400 && response.url().includes('/assets/'))) {
          problems.push(String(response.status()) + ' ' + response.url())
        }
      })
      await use()
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }

export function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}
export const field = (page: Page, name: string) => page.getByLabel(name, { exact: true })

export async function signInSample(page: Page, role: 'brand' | 'creator', name: RegExp) {
  await page.goto('/' + role + '/login')
  await page.getByRole('button', { name }).click()
  await expect(page).toHaveURL(/\/workspace$/)
}
export async function secondMember(browser: Browser, baseURL: string | undefined) {
  return browser.newPage({ baseURL, reducedMotion: 'reduce', timezoneId: 'Asia/Kolkata' })
}
export async function state(page: Page): Promise<Snapshot> {
  const response = await page.request.get('/api/v1/state')
  expect(response.ok()).toBe(true)
  return (await response.json()).data
}
export async function approve(page: Page) {
  await button(page, 'Accept').click()
  await button(page, 'Accept these terms').click()
  await expect(button(page, 'Accept these terms')).toBeHidden()
}
export async function confirmReceipt(page: Page, kind: 'gift' | 'payment' | 'perk') {
  await button(page, 'I received the ' + kind).click()
  await button(page, 'Yes, I have it').click()
  await expect(button(page, 'Yes, I have it')).toBeHidden()
}
