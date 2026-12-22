import {
  test,
  expect,
  field,
  button,
  signInSample,
  secondMember,
  approve,
  confirmReceipt,
  state,
} from './setup.ts'
import type { Page } from '@playwright/test'

async function sendWork(page: Page, link: string) {
  await button(page, 'Share the work').click()
  await field(page, 'Link to the work').fill(link)
  await button(page, 'Send work').click()
  await expect(button(page, 'Send work')).toBeHidden()
}

test('brand and creator counter, agree, exchange messages, revise, approve, acknowledge and review', async ({
  page,
  browser,
  baseURL,
}) => {
  const reviewer = await browser.newContext({ baseURL, reducedMotion: 'reduce', timezoneId: 'Asia/Kolkata' })
  const brand = await reviewer.newPage()
  try {
    await signInSample(page, 'creator', /Tara Mehta/)
    await signInSample(brand, 'brand', /Goodform Studio/)
    await page.goto('/inbox')
    await page
      .getByRole('link', { name: /A rooftop lookbook/ })
      .first()
      .click()
    await button(page, 'Counter').click()
    const dialog = page.getByRole('dialog', { name: 'Counter with new terms' })
    await dialog.getByLabel('Fee', { exact: true }).fill('24000')
    await dialog
      .getByLabel('Why the change?')
      .fill('The new fee covers an assistant for the additional looks.')
    await button(page, 'Send counter').click()
    await expect(dialog).toBeHidden()
    await brand.goto(page.url())
    await expect(brand.getByText(/24,000/).first()).toBeVisible()
    await approve(brand)
    await field(brand, 'Message').fill('We can supply a rack for the clothes.')
    await button(brand, 'Send').click()
    await expect(brand.getByText('We can supply a rack for the clothes.')).toBeVisible()
    await page.reload()
    await expect(page.getByText('We can supply a rack for the clothes.')).toBeVisible()
    await sendWork(page, 'https://example.org/first-cut')
    await brand.reload()
    const previous = await brand.context().newPage()
    await previous.goto(brand.url())
    await button(previous, 'Approve work').click()
    await expect(button(previous, 'Yes, approve')).toBeEnabled()
    await brand.bringToFront()
    await button(brand, 'Ask for changes').click()
    await field(brand, 'What should change?').fill('Use the outdoor shot to open.')
    await button(brand, 'Send notes').click()
    await expect(button(brand, 'Send notes')).toBeHidden()
    await page.reload()
    await sendWork(page, 'https://example.org/final-cut')
    await previous.bringToFront()
    await previous.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(button(previous, 'Yes, approve')).toBeDisabled()
    await expect(previous.getByText(/This project changed while this was open/)).toBeVisible()
    await previous.close()
    await brand.reload()
    await expect(button(brand, 'Ask for changes')).toHaveCount(0)
    await button(brand, 'Approve work').click()
    await button(brand, 'Yes, approve').click()
    await expect(button(brand, 'Yes, approve')).toBeHidden()
    await page.reload()
    await confirmReceipt(page, 'payment')
    await button(page, 'Leave a review').click()
    const fourthStar = page.getByRole('radio', { name: '4 stars' })
    await page.locator('label').filter({ has: fourthStar }).click()
    await expect(fourthStar).toBeChecked()
    await field(page, 'How was it to work together?').fill('Clear notes and a good handover.')
    await button(page, 'Send review').click()
    await expect(button(page, 'Send review')).toBeHidden()
    const data = await state(brand)
    const project = data.collabs.find((c) => c.title === 'A rooftop lookbook')
    expect(project).toMatchObject({
      stage: 'completed',
      cashReceived: true,
      perkReceived: false,
      revisionsUsed: 1,
    })
    expect(project?.terms.fee).toBe(24000)
    // Neither side can read the other's review before writing their own.
    expect(data.reviews).toEqual([])
    expect(JSON.stringify(data)).not.toContain('Clear notes and a good handover.')
    await brand.reload()
    await expect(brand.getByText(/Write yours to read it/).first()).toBeVisible()
    await button(brand, 'Leave a review').click()
    await brand
      .locator('label')
      .filter({ has: brand.getByRole('radio', { name: '5 stars' }) })
      .click()
    await field(brand, 'How was it to work together?').fill('Quick, careful and kind.')
    await button(brand, 'Send review').click()
    await expect(button(brand, 'Send review')).toBeHidden()
    await expect(brand.getByText('Clear notes and a good handover.')).toBeVisible()
    expect((await state(page)).reviews).toHaveLength(2)
  } finally {
    await reviewer.close()
  }
})

test('a brand posts a no-obligation gift, reviews a pitch and closes intake without losing the application', async ({
  page,
  browser,
  baseURL,
}) => {
  const creator = await secondMember(browser, baseURL)
  try {
    await signInSample(page, 'brand', /Goodform Studio/)
    await signInSample(creator, 'creator', /Tara Mehta/)
    await page.goto('/briefs/new')
    await field(page, 'Title').fill('Sunday tasting')
    await field(page, 'The idea').fill('Visit our pop-up with a friend this Sunday.')
    await field(page, 'Craft').selectOption('Food')
    await field(page, 'Where').fill('Bengaluru')
    await field(page, 'Applications close').fill('2035-04-01')
    await page.getByRole('radio', { name: /^Gift/ }).click()
    await field(page, 'The perk').fill('Two seats at the tasting table')
    await field(page, 'Arrives by').fill('2035-05-01')
    await button(page, 'Post brief').click()
    await expect(page).toHaveURL(/\/briefs\/b_/)
    await creator.goto(page.url())
    await creator.getByRole('link', { name: 'Apply', exact: true }).click()
    await field(creator, 'Your pitch').fill('I can stop by after my morning shoot.')
    await button(creator, 'Send application').click()
    await expect(creator).toHaveURL(/\/inbox\/c_/)
    await page.reload()
    const list = page.getByRole('list', { name: 'Applicants' })
    await list.getByRole('button', { name: 'Shortlist Tara Mehta' }).click()
    await page.getByRole('radio', { name: /Shortlisted/ }).click()
    await expect(list.getByRole('listitem')).toHaveCount(1)
    await button(page, 'Close applications').click()
    await button(page, 'Yes, close').click()
    await expect(page.getByText('Applications are closed').first()).toBeVisible()
    await list.getByRole('link', { name: /Review Tara Mehta/ }).click()
    await approve(page)
    await creator.reload()
    await expect(button(creator, 'Share the work')).toHaveCount(0)
    await confirmReceipt(creator, 'gift')
    expect((await state(page)).collabs[0]).toMatchObject({
      title: 'Sunday tasting',
      stage: 'completed',
      perkReceived: true,
    })
  } finally {
    await creator.close()
  }
})

test('a creator can ask another creator to take the lead on an unpaid collaboration', async ({
  page,
  browser,
  baseURL,
}) => {
  const peer = await secondMember(browser, baseURL)
  try {
    await signInSample(page, 'creator', /Kabir Singh/)
    await signInSample(peer, 'creator', /Tara Mehta/)
    await page.goto('/propose/tara')
    await page.getByRole('radio', { name: /Tara makes it/ }).click()
    await page.getByRole('radio', { name: /^Unpaid/ }).click()
    await field(page, 'Title').fill('An evening in the market')
    await field(page, 'Message').fill('Could you style the stallholders for portraits?')
    await field(page, 'The work').fill('You style the portraits and I shoot five stills.')
    await field(page, 'Usage rights').fill('Portfolio only. No advertising.')
    await page.getByLabel(/^Credit/).fill('Joint credits on both portfolios')
    await field(page, 'Due').fill('2035-04-05')
    await button(page, 'Send offer').click()
    await expect(page).toHaveURL(/\/inbox\/c_/)
    await peer.goto(page.url())
    await approve(peer)
    await expect(button(peer, 'Share the work')).toBeVisible()
    const data = await state(page)
    expect(data.collabs[0]).toMatchObject({
      stage: 'active',
      makerId: 'sample_tara',
      terms: { mode: 'unpaid', fee: 0 },
    })
    await button(peer, 'Ask to cancel').click()
    await field(peer, 'Why do you need to stop?').fill('The market is closed that day.')
    await button(peer, 'Send request').click()
    await expect(button(peer, 'Send request')).toBeHidden()
    await page.reload()
    await button(page, 'Agree to cancel').click()
    await button(page, 'Yes, cancel').click()
    await expect(button(page, 'Yes, cancel')).toBeHidden()
    expect((await state(peer)).collabs[0].stage).toBe('cancelled')
  } finally {
    await peer.close()
  }
})
