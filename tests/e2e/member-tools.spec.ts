import { test, expect, button, field, approve, confirmReceipt, secondMember, signInSample } from './setup.ts'
import { audit, noOverflow, settled } from './accessibility.ts'

const pages = ['/bookings', '/wallet', '/notifications', '/briefs/yours', '/briefs/applied', '/inbox']

test('an accepted offer reaches the calendar, wallet and bell on both sides', async ({
  page,
  browser,
  baseURL,
}) => {
  await signInSample(page, 'creator', /Tara Mehta/)
  const menu = page.getByRole('navigation', { name: 'Your account' })
  const brand = await secondMember(browser, baseURL)
  await signInSample(brand, 'brand', /Goodform Studio/)
  await brand.goto('/notifications')
  await settled(brand)

  await menu.getByRole('link', { name: /^Messages/ }).click()
  await field(page, 'Search messages').fill('goodform')
  await page.getByRole('link', { name: /A rooftop lookbook/ }).click()
  await approve(page)
  await menu.getByRole('link', { name: 'Bookings' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Bookings' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'A rooftop lookbook' })).toBeVisible()
  await menu.getByRole('link', { name: 'Wallet' }).click()
  await expect(page.getByRole('region', { name: 'Coming in' })).toContainText('₹22,000')

  await brand.reload()
  await brand.getByRole('link', { name: /^Tara accepted your terms/ }).click()
  await expect(brand.getByRole('heading', { level: 1, name: 'A rooftop lookbook' })).toBeVisible()
  await field(brand, 'Message').fill('See you on the roof.')
  await button(brand, 'Send').click()
  await expect(brand.getByText('See you on the roof.')).toBeVisible()
  await page.reload()
  await page.getByRole('link', { name: /^Notifications/ }).click()
  await expect(page.getByRole('link', { name: /^Goodform Studio sent you a message/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toBeVisible()

  await page.getByRole('link', { name: /^Goodform Studio sent you a message/ }).click()
  await confirmReceipt(page, 'payment')
  await brand.goto('/wallet')
  await expect(brand.getByRole('region', { name: 'Going out' })).toContainText('₹22,000')
  await expect(brand.getByText(/They confirmed it arrived/)).toBeVisible()
  await brand.close()
})

test('the member sections fit and read well from small phones to wide screens', async ({ page }) => {
  test.slow()
  await signInSample(page, 'creator', /Tara Mehta/)
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const route of [...pages, '/workspace', '/creators', '/briefs', '/p/tara']) {
      await page.goto(route)
      await settled(page)
      await noOverflow(page)
      if (pages.includes(route) && (width === 320 || width === 1440)) await audit(page)
    }
    const side = page.getByRole('navigation', { name: 'Your account' })
    const tabs = page.getByRole('navigation', { name: 'Shortcuts' })
    await expect(width < 1024 ? tabs : side).toBeVisible()
    await expect(width < 1024 ? side : tabs).toBeHidden()
  }
  await page.setViewportSize({ width: 320, height: 800 })
  await button(page, 'Open menu').click()
  await page.getByRole('dialog', { name: 'Menu' }).getByRole('link', { name: 'Wallet' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Wallet' })).toBeVisible()
})

test('member sections open even if the connection drops after sign-in', async ({ page }) => {
  await signInSample(page, 'creator', /Tara Mehta/)
  const ready = ['Bookings', 'Wallet', 'Notifications', 'Inbox', 'Calls'].map((name) =>
    page.waitForResponse((r) => r.url().includes('/assets/' + name) && r.ok(), { timeout: 10_000 }),
  )
  await page.goto('/creators')
  await Promise.all(ready)
  await page.route('**/assets/*.js', (route) => route.abort())
  const menu = page.getByRole('navigation', { name: 'Your account' })
  for (const name of ['Bookings', 'Wallet']) {
    await menu.getByRole('link', { name }).click()
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  }
})
