import { test, expect, button, field, signInSample, state, secondMember } from './setup.ts'

test('a report stays private while blocking immediately prevents conversation on both sides', async ({
  page,
  browser,
  baseURL,
}) => {
  const second = await secondMember(browser, baseURL)
  try {
    await signInSample(page, 'creator', /Tara Mehta/)
    await signInSample(second, 'creator', /Kabir Singh/)
    await page.goto('/inbox')
    await page
      .getByRole('link', { name: /Rooftop portrait exchange/ })
      .first()
      .click()
    const thread = page.url()
    await button(page, 'More options').click()
    await button(page, 'Report').click()
    await expect(page.getByRole('dialog', { name: 'Report Kabir Singh' })).toBeVisible()
    const reason = 'Sample report for private viewing.'
    await field(page, 'What happened?').fill(reason)
    await button(page, 'Send report').click()
    await expect(page.getByText('Report saved').first()).toBeVisible()
    await button(page, 'More options').click()
    await button(page, 'Block').click()
    await button(page, 'Block Kabir Singh').click()
    await expect(page.getByText(/This project is read-only/)).toBeVisible()
    await expect(field(page, 'Message')).toHaveCount(0)
    await second.goto(thread)
    await expect(second.getByText(/This project is read-only/)).toBeVisible()
    expect(JSON.stringify(await state(second))).not.toContain(reason)
    await page.goto('/settings')
    await page.getByRole('button', { name: /^Unblock/ }).click()
    await expect(page.getByText('Unblocked', { exact: true })).toBeVisible()
    await second.reload()
    await expect(field(second, 'Message')).toBeVisible()
  } finally {
    await second.close()
  }
})

test('featured pairs respond to keyboard with animations enabled and the menu closes on Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const pair = page.getByRole('region', { name: 'Featured pair' })
  await expect(pair).toContainText('Tara Mehta')
  await pair.getByRole('button', { name: /Show another pair/i }).focus()
  await page.keyboard.press('Enter')
  await expect(pair).toContainText('Dev Nair')
  await expect(pair).not.toContainText('Tara Mehta')
  await pair.getByRole('link', { name: 'Dev Nair', exact: true }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Dev Nair', level: 1 })).toBeVisible()
  const menu = button(page, 'Open menu')
  await menu.click()
  const dialog = page.getByRole('dialog', { name: 'Menu' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(menu).toBeFocused()
})
