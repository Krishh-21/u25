import { expect, type Page } from '@playwright/test'
import { test, enrol, isolate } from './launch.ts'
import { audit, settled, noOverflow } from './accessibility.ts'
import { button } from './setup.ts'

test.use({ ignoreHTTPSErrors: true, trace: 'off', screenshot: 'off', video: 'off' })
test.describe.configure({ timeout: 120_000 })

async function inspect(page: Page, route: string) {
  for (const width of [320, 360, 768, 1440]) {
    await test.step(route + ' at ' + width + 'px', async () => {
      await page.setViewportSize({ width, height: width === 360 ? 800 : 960 })
      // Load at the target width. This also checks initial mobile layout and responsive image selection.
      await page.goto(route)
      await settled(page)
      if (width === 320) {
        const header = await page.evaluate(() =>
          Object.fromEntries(
            ['#root', '.top', '.top .brand', '.top-side', '.top .wordmark', '.top button.narrow-only'].map(
              (sel) => {
                const el = document.querySelector(sel)
                const r = el?.getBoundingClientRect()
                return [
                  sel,
                  r
                    ? {
                        left: Math.round(r.left),
                        right: Math.round(r.right),
                        height: Math.round(r.height),
                        width: Math.round(r.width),
                      }
                    : null,
                ]
              },
            ),
          ),
        )
        const menu = header['.top button.narrow-only']
        if (menu) {
          expect.soft(menu.right, route).toBeLessThanOrEqual(width)
          expect.soft(menu.height, route).toBeGreaterThanOrEqual(44)
          expect.soft(menu.width, route).toBeGreaterThanOrEqual(44)
        }
        if (header['.top .wordmark'] && header['.top-side']?.width)
          expect.soft(header['.top .wordmark'].right, route).toBeLessThanOrEqual(header['.top-side'].left)
      }
      await noOverflow(page)
      if (width === 360 || width === 1440) await audit(page)
    })
  }
}

test('TLS release pages and signed-in controls are labelled, readable and contained across viewport sizes', async ({
  page,
  site,
}) => {
  const checks = await isolate(page.context(), site)
  for (const path of [
    '/',
    '/connect',
    '/creator/signup',
    '/brand/signup',
    '/creator/recover',
    '/brand/recover',
    '/brand/login',
    '/terms',
    '/privacy',
    '/support',
  ])
    await inspect(page, path)
  await enrol(page, site, 'creator')
  await inspect(page, '/support')
  await inspect(page, '/settings')
  await button(page, 'Close account').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.setViewportSize({ width: 360, height: 800 })
  await noOverflow(page)
  await audit(page)
  expect(checks).toEqual({ errors: [], external: [] })
})
test('changing orientation keeps the header usable and the public account forms within the viewport', async ({
  page,
  site,
}) => {
  const checks = await isolate(page.context(), site)
  for (const route of ['/', '/brand/signup', '/creator/recover']) {
    await page.goto(route)
    await settled(page)
    for (const width of [320, 768, 360, 1440]) {
      await page.setViewportSize({ width, height: width <= 360 ? 740 : 880 })
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const bounds = (sel: string) => document.querySelector(sel)?.getBoundingClientRect()
              const logo = bounds('.top .wordmark')
              const controls = bounds('.top-side')
              const menu = bounds('.top button.narrow-only')
              return {
                contained: document.documentElement.scrollWidth <= innerWidth + 1,
                separated: Boolean(
                  logo && controls && (controls.width === 0 || logo.right <= controls.left + 1),
                ),
                canOpen: innerWidth > 360 || Boolean(menu && menu.width >= 44 && menu.right <= innerWidth),
                settled: document
                  .getAnimations()
                  .every((a) => !(a instanceof CSSTransition) || a.playState !== 'running'),
              }
            }),
          { message: route + ' after resize to ' + width },
        )
        .toEqual({ contained: true, separated: true, canOpen: true, settled: true })
      await noOverflow(page)
    }
  }
  expect(checks).toEqual({ errors: [], external: [] })
})
