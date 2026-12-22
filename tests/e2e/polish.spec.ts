import type { Locator } from '@playwright/test'
import { button, expect, field, signInSample, test } from './setup.ts'
import { audit, noOverflow, settled } from './accessibility.ts'

const phone = { width: 390, height: 844 }

/** On screen, with nothing laid over it. */
const reachable = (target: Locator) =>
  expect
    .poll(() =>
      target.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return box.top >= 0 && box.bottom <= innerHeight && (el === top || el.contains(top))
      }),
    )
    .toBe(true)

test('a half-written brief is kept until the member agrees to leave, even when logging out', async ({
  page,
}) => {
  await signInSample(page, 'brand', /Goodform Studio/)
  await page.getByRole('link', { name: 'Post a brief' }).click()
  await field(page, 'Title').fill('Sunday service film')
  const ask = page.getByRole('dialog', { name: 'Leave this brief?' })
  await page.goBack()
  await ask.getByRole('button', { name: 'Keep writing' }).click()
  await expect(field(page, 'Title')).toHaveValue('Sunday service film')
  await button(page, 'Account').click()
  await button(page, 'Log out').click()
  await expect(ask).toBeVisible()
  await audit(page)
  await ask.getByRole('button', { name: 'Leave' }).click()
  await expect(page.getByRole('link', { name: 'Join', exact: true })).toBeVisible()
  // Coming back to the front page must not sign the next person out.
  await signInSample(page, 'brand', /Goodform Studio/)
  await page.goto('/')
  await expect(button(page, 'Account')).toBeVisible()
})

test('Escape never throws a counter-offer away, and long dialogs keep their button in reach', async ({
  page,
}) => {
  await page.setViewportSize(phone)
  await signInSample(page, 'creator', /Tara Mehta/)
  await page.goto('/inbox')
  await page
    .getByRole('link', { name: /A rooftop lookbook/ })
    .first()
    .click()
  await button(page, 'Accept').click()
  await reachable(button(page, 'Accept these terms'))
  await audit(page)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()

  await button(page, 'Counter').click()
  const form = page.getByRole('dialog', { name: 'Counter with new terms' })
  await reachable(button(page, 'Send counter'))
  const why = form.getByLabel('Why the change?')
  await why.fill('An assistant for the extra looks.')
  // Browsers may force a dialog closed on a repeated Escape, so press it more often than anyone would.
  for (let i = 0; i < 5; i++) await page.keyboard.press('Escape')
  await expect(form).toBeVisible()
  const ask = page.getByRole('dialog', { name: 'Discard what you wrote?' })
  if (!(await ask.isVisible())) await page.keyboard.press('Escape')
  await expect(ask).toBeVisible()
  await audit(page)
  await ask.getByRole('button', { name: 'Keep writing' }).click()
  await expect(why).toHaveValue('An assistant for the extra looks.')
  await form.getByRole('button', { name: 'Close' }).click()
  await ask.getByRole('button', { name: 'Discard' }).click()
  await expect(form).toBeHidden()
})

test('a new creator sets up on a phone and lands on what to do next', async ({ page }) => {
  await page.setViewportSize(phone)
  await page.goto('/creator/signup')
  const added = await page.request.post('/api/v1/auth/register', {
    headers: { 'X-Featfolk': '1' },
    data: {
      name: 'Asha Rao',
      role: 'creator',
      email: 'asha@example.test',
      password: 'a-long-practice-phrase',
    },
  })
  expect(added.ok()).toBe(true)
  await page.goto('/onboarding')
  await reachable(button(page, 'Continue'))
  await audit(page)
  await field(page, 'One line about what you do').fill('Films about food')
  await field(page, 'City').fill('Mumbai')
  await button(page, 'Continue').click()
  await page.getByRole('checkbox', { name: 'Film', exact: true }).check()
  await reachable(button(page, 'Continue'))
  await button(page, 'Continue').click()
  await button(page, 'Continue').click()
  await button(page, 'Publish profile').click()
  const steps = page.getByRole('region', { name: 'Get going' })
  await expect(steps).toBeVisible()
  await expect(steps).toContainText('0 of')
  await audit(page)
  await steps.getByRole('link', { name: 'Apply to a casting call' }).click()
  await expect(page).toHaveURL(/\/briefs$/)
})

test('phones show the idea first and keep Apply in reach', async ({ page }) => {
  await page.setViewportSize(phone)
  await page.goto('/briefs')
  await page.getByRole('link', { name: 'Streetwear in motion' }).click()
  const apply = page.getByRole('link', { name: 'Apply', exact: true })
  await reachable(apply)
  const idea = await page.locator('.brief-body .bio').boundingBox()
  const terms = await page.getByLabel('Offered terms').boundingBox()
  expect(idea!.y).toBeLessThan(terms!.y)
  await expect(page.locator('.facts > div').first()).toContainText('₹18,000')
  await audit(page)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await reachable(apply)
  // The bar must not sit on the end of the page.
  const end = await page.locator('.foot .fine').boundingBox()
  expect(end!.y + end!.height).toBeLessThanOrEqual((await apply.boundingBox())!.y)
  await page.goto('/p/tara')
  await expect(page.locator('.quick')).toContainText('Starts at')
  await reachable(page.getByRole('link', { name: 'Pitch Tara' }))
  await audit(page)
})

test('example offers take turns, hold still when asked, and never move the page', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const box = page.locator('.exchange')
  await button(page, 'Stop switching examples').scrollIntoViewIfNeeded()
  const height = (await box.boundingBox())!.height
  const chosen = box.locator(':checked')
  await expect(chosen).toHaveValue('mixed')
  await expect(chosen).toHaveValue('unpaid', { timeout: 9000 })
  await expect(page.getByRole('region', { name: 'Example offer' })).toHaveCount(1)
  await button(page, 'Stop switching examples').click()
  const held = await chosen.inputValue()
  await page.waitForTimeout(6000)
  await expect(chosen).toHaveValue(held)
  expect((await box.boundingBox())!.height).toBe(height)
  await audit(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await expect(box).toBeVisible()
  await expect(button(page, 'Stop switching examples')).toHaveCount(0)
})

test('the record crate turns by itself, holds still when asked, and never moves the page', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const crate = page.getByRole('region', { name: 'Dig through the crate' })
  const front = crate.getByRole('tab', { selected: true })
  const line = crate.locator('.turn-line span')
  await button(page, 'Stop flipping records').scrollIntoViewIfNeeded()
  await settled(page)
  const height = (await crate.boundingBox())!.height
  await expect(front).toContainText('Fashion')
  await expect(front).toContainText('Film', { timeout: 9000 })
  await button(page, 'Stop flipping records').click()
  await expect(line).toHaveClass(/held/)
  const held = await front.textContent()
  await page.waitForTimeout(5000)
  await expect(front).toHaveText(held!)
  expect((await crate.boundingBox())!.height).toBe(height)
  await audit(page)

  // The record that goes over falls in front of the others, not behind them.
  const falls = await crate.evaluate(async (el) => {
    const going = el.querySelector('.slot.on')!
    el.querySelector<HTMLElement>('[aria-label="Next record"]')!.click()
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
    const box = going.getBoundingClientRect()
    return going.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
  })
  expect(falls).toBe(true)
  await expect(front).toContainText('Music')

  await crate.locator('.slot.on .sleeve').click()
  await expect(page).toHaveURL(/\/p\/[^/]+\/work\/\d$/)
  await page.goBack()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await expect(front).toContainText('Fashion')
  await expect(line).toHaveCount(0)
  await expect(button(page, 'Stop flipping records')).toHaveCount(0)
})

test('the record crate fits a small phone and answers to touch and keys', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const crate = page.getByRole('region', { name: 'Dig through the crate' })
  await button(page, 'Stop flipping records').scrollIntoViewIfNeeded()
  await settled(page)
  await button(page, 'Stop flipping records').click()
  await noOverflow(page)
  const boxes = (what: string) =>
    crate.locator(what).evaluateAll((els) =>
      els.map((el) => {
        const box = el.getBoundingClientRect()
        return { top: Math.round(box.top), short: Math.min(box.width, box.height) }
      }),
    )
  // The buttons share one row, and every tab is large enough to touch, however far back it stands.
  expect(new Set((await boxes('.row > *')).map((box) => box.top)).size).toBe(1)
  await expect
    .poll(async () => Math.min(...(await boxes('[role=tab]')).map((box) => box.short)))
    .toBeGreaterThanOrEqual(24)
  await crate.getByRole('tab', { name: /^Beauty/ }).click()
  await expect(crate.getByRole('tabpanel')).toContainText('After a swim')
  await page.keyboard.press('ArrowRight')
  const front = crate.getByRole('tab', { selected: true })
  await expect(front).toBeFocused()
  await expect(front).toContainText('Food')
})

test('the focused control is never behind the phone tabs or a save bar', async ({ page, browserName }) => {
  await page.setViewportSize(phone)
  await signInSample(page, 'creator', /Tara Mehta/)
  for (const path of ['/workspace', '/creators', '/briefs', '/workspace/profile']) {
    await page.goto(path)
    await settled(page)
    // The router restores the scroll position just after a page loads. Nobody presses Tab that soon.
    await page.waitForTimeout(500)
    const hidden: string[] = []
    for (let i = 0; i < 40; i++) {
      // Safari steps through links with Option and Tab.
      await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab')
      const look = () =>
        page.evaluate(() => {
          const el = document.activeElement
          const bars = [...document.querySelectorAll('.tabs, .save-bar')]
          if (!el || el === document.body || bars.some((bar) => bar.contains(el))) return ''
          const box = el.getBoundingClientRect()
          const edge = Math.min(...bars.map((bar) => bar.getBoundingClientRect().top))
          // A tall text box only has to show where typing starts.
          const needed = el.localName === 'textarea' ? box.top + 44 : box.bottom
          return box.height < 300 && needed > edge + 1
            ? `${el.tagName} ${(el.textContent || el.getAttribute('aria-label') || '').slice(0, 30)} ${Math.round(box.bottom)}>${Math.round(edge)}`
            : ''
        })
      // Safari scrolls a moment after moving focus, and later still on a busy machine.
      let covered = await look()
      for (let wait = 0; covered && wait < 30; wait++) {
        await page.waitForTimeout(100)
        covered = await look()
      }
      if (covered) hidden.push(covered)
    }
    expect(hidden, path).toEqual([])
  }
})
