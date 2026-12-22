import { test, expect, button, field, approve, secondMember, signInSample } from './setup.ts'
import { audit, noOverflow, settled } from './accessibility.ts'

test('a brand runs a campaign from applicants to drafts and results', async ({ page, browser, baseURL }) => {
  test.slow()
  await signInSample(page, 'brand', /Goodform Studio/)
  await page.goto('/briefs/yours')
  await page.getByRole('link', { name: 'Streetwear in motion' }).click()
  await expect(page.getByRole('region', { name: 'Creators who fit' })).toBeVisible()
  // The big footer name is sized to the space beside the menu, so it stays on one line.
  const mark = page.locator('.foot-mark .wordmark')
  expect(
    await mark.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).fontSize)),
  ).toBeLessThan(1)
  await settled(page)
  await audit(page)

  await page.goto('/campaigns')
  await button(page, 'New campaign').click()
  await field(page, 'Name').fill('Skate season')
  await field(page, 'Budget (optional)').fill('60,000')
  await page.getByRole('checkbox', { name: 'Streetwear in motion', exact: true }).check()
  await page.getByRole('checkbox', { name: /A rooftop lookbook, Tara/ }).check()
  await button(page, 'Save campaign').click()
  await expect(page.getByRole('heading', { level: 1, name: 'Skate season' })).toBeVisible()
  await expect(page.getByText('₹0 agreed of ₹60,000, ₹60,000 left')).toBeVisible()

  const maker = await secondMember(browser, baseURL)
  await signInSample(maker, 'creator', /Tara Mehta/)
  await maker.goto('/inbox')
  await maker.getByRole('link', { name: /A rooftop lookbook/ }).click()
  await approve(maker)
  await button(maker, 'Share a draft').click()
  await field(maker, 'Name').fill('Look one')
  await maker.locator('input[type=file]').setInputFiles('web/public/media/skate.webp')
  await expect(maker.getByRole('dialog').getByText('Replace')).toBeVisible()
  await button(maker, 'Share draft').click()
  await expect(maker.getByRole('dialog')).toBeHidden()

  await page.goto('/notifications')
  await page.getByRole('link', { name: /^Tara shared a draft/ }).click()
  const canvas = page.getByRole('button', { name: 'Choose a spot on Look one' })
  await expect
    .poll(() => canvas.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
  await canvas.click({ position: { x: 40, y: 60 } })
  await field(page, 'Your note').fill('Brighter here, please.')
  await button(page, 'Add note').click()
  await expect(page.getByRole('list', { name: 'Notes on Look one' })).toContainText('Brighter here, please.')
  await audit(page)

  await maker.reload()
  await maker.getByRole('button', { name: /Sorted: Brighter here/ }).click()
  await expect(maker.getByRole('button', { name: /Sorted: Brighter here/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await button(maker, 'Share the work').click()
  await field(maker, 'Link to the work').fill('https://example.org/lookbook')
  await button(maker, 'Send work').click()
  await button(maker, 'Add a post').click()
  await field(maker, 'Link to the post').fill('https://example.org/post')
  await field(maker, 'Views').fill('12,500')
  await button(maker, 'Save results').click()
  await expect(maker.getByRole('region', { name: 'Results' })).toContainText('12,500')

  await page.goto('/campaigns')
  await page.getByRole('link', { name: 'Skate season' }).click()
  await expect(page.getByText('₹22,000 agreed of ₹60,000, ₹38,000 left')).toBeVisible()
  await expect(page.getByRole('region', { name: 'So far' })).toContainText('12,500')
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const target of ['/campaigns', page.url()]) {
      await page.goto(target)
      await settled(page)
      await noOverflow(page)
      if (width !== 768) await audit(page)
    }
    await maker.setViewportSize({ width, height: 900 })
    await noOverflow(maker)
  }
  await maker.close()
})

test('Hindi covers the menu and an offer, stays readable, and is remembered', async ({ page }) => {
  await signInSample(page, 'creator', /Tara Mehta/)
  await page.goto('/settings')
  await page
    .locator('label')
    .filter({ has: page.getByRole('radio', { name: 'हिन्दी' }) })
    .click()
  await page.goto('/inbox')
  await page.getByRole('link', { name: /A rooftop lookbook/ }).click()
  await expect(button(page, 'स्वीकार करें')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1, name: 'A rooftop lookbook' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi')
  for (const width of [320, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await settled(page)
    await noOverflow(page)
  }
  await audit(page)
})
