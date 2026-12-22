import { test, expect, signInSample, field } from './setup.ts'
import { settled, noOverflow, audit } from './accessibility.ts'

test('the two landing actions fit common laptop and mobile sizes with no clipped content', async ({
  page,
}) => {
  for (const [width, height] of [
    [1440, 900],
    [1366, 768],
    [1280, 720],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [360, 800],
  ]) {
    await page.setViewportSize({ width, height })
    await page.goto('/')
    await settled(page)
    await noOverflow(page)
    for (const name of ['Browse creators', 'Join Featfolk']) {
      const area = await page.getByRole('link', { name, exact: true }).first().boundingBox()
      expect.soft(area && Math.ceil(area.y + area.height), name + ' at ' + width).toBeLessThanOrEqual(height)
    }
  }
})

test('public pages are navigable with reduced motion, labelled and free of critical contrast errors', async ({
  page,
}) => {
  test.slow() // Multiple complete accessibility scans in each engine.
  for (const route of [
    '/',
    '/creators',
    '/brands',
    '/p/tara',
    '/briefs',
    '/creator/login',
    '/brand/signup',
  ]) {
    await page.goto(route)
    await settled(page)
    await audit(page)
  }
})

test('discovery controls fit on phones and tablets without horizontal scrolling', async ({ page }) => {
  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: width === 360 ? 800 : 1024 })
    for (const route of ['/creators', '/briefs']) {
      await page.goto(route)
      await settled(page)
      if (width === 360) await page.getByRole('button', { name: /^Filters/ }).click()
      const price = field(page, route === '/creators' ? 'Starting fee up to' : 'Cash fee from')
      await expect(price).toBeVisible()
      const controls = page.getByRole('search')
      const clipped = await controls.evaluate((node) =>
        [...node.querySelectorAll('input,select,button')]
          .filter((el) => {
            const { width, left, right } = el.getBoundingClientRect()
            return width > 1 && (left < 0 || right > innerWidth + 1)
          })
          .map((el) => el.getAttribute('aria-label') ?? el.localName),
      )
      expect(clipped).toEqual([])
      await noOverflow(page)
      if (width === 360) await audit(page)
    }
  }
})

test('a member can use the workspace, inbox, editor and deal forms at a narrow mobile width', async ({
  page,
}) => {
  test.slow() // Runs nine independent axe checks, including an open counter-offer dialog.
  await page.setViewportSize({ width: 360, height: 800 })
  await signInSample(page, 'creator', /Tara Mehta/)
  for (const route of [
    '/workspace',
    '/inbox',
    '/bookings',
    '/wallet',
    '/notifications',
    '/workspace/profile',
    '/propose/kabir',
    '/briefs/new',
    '/settings',
    '/saved',
  ]) {
    await page.goto(route)
    await settled(page)
    await noOverflow(page)
    await audit(page)
  }
  await page.goto('/inbox')
  await page
    .getByRole('link', { name: /A rooftop lookbook/ })
    .first()
    .click()
  await settled(page)
  await noOverflow(page)
  await audit(page)
  await page.getByRole('button', { name: 'Counter', exact: true }).click()
  await expect(field(page, 'Fee')).toBeVisible()
  await noOverflow(page)
  await audit(page)
})
