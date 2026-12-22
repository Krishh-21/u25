import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import type { Role } from '../../shared/contracts.ts'
import { settings, start } from '../../server/runtime.ts'
import { test, expect, field, button, secondMember, state, approve } from './setup.ts'

async function join(page: Page, role: Role, name: string, email: string, secret: string) {
  const brand = role === 'brand'
  await page.goto('/' + role + '/signup')
  await field(page, brand ? 'Brand name' : 'Your name').fill(name)
  await field(page, 'Email').fill(email)
  await field(page, 'Password').fill(secret)
  await button(page, 'Create account').click()
  await field(page, 'One line about what you do').fill(
    brand ? 'Small-run books and stationery' : 'Illustrated book covers',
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
}

test.use({ rehearsal: false, trace: 'off', screenshot: 'off' })

test('the same browser can explore the demo without replacing its separate member session', async ({
  page,
  baseURL,
}) => {
  const practice = await start({
    ...settings({}, [], process.env.FEATFOLK_BROWSER_ROOT),
    port: 0,
    demo: true,
    database: ':memory:',
  })
  try {
    const address = practice.server.address()
    if (!address || typeof address === 'string') throw new Error('Missing practice endpoint')
    const origin = 'http://127.0.0.1:' + address.port
    await join(page, 'creator', 'Geeta Paul', 'geeta@example.test', randomBytes(16).toString('hex'))
    await page.goto(origin + '/creator/login')
    await page.getByRole('button', { name: /Tara Mehta/ }).click()
    await expect(page).toHaveURL(origin + '/workspace')
    await expect(page.getByRole('heading', { name: 'Hey, Tara' })).toBeVisible()
    await page.goto(baseURL + '/workspace')
    await expect(page.getByRole('heading', { name: 'Hey, Geeta' })).toBeVisible()
    await page.goto(origin + '/settings')
    await button(page, 'Log out').first().click()
    await expect(page).toHaveURL(origin + '/')
    await page.goto(baseURL + '/workspace')
    await expect(page.getByRole('heading', { name: 'Hey, Geeta' })).toBeVisible()
  } finally {
    await practice.stop()
  }
})

async function focusAgain(page: Page) {
  await page.bringToFront()
  // Headless engines may keep more than one page "visible" at once.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
}

test('saving from an older editor cannot republish a listing hidden on a second tab', async ({
  page,
  request,
}) => {
  await join(page, 'creator', 'Asha Roy', 'asha@example.test', randomBytes(16).toString('hex'))
  await page.goto('/workspace/profile')
  await field(page, 'About').fill('Draft visible to the editor only')
  const settings = await page.context().newPage()
  try {
    await settings.goto('/settings')
    const visible = settings.getByRole('checkbox', { name: /Listed publicly/ })
    await settings.locator('label').filter({ has: visible }).click()
    await expect(visible).not.toBeChecked()
    await focusAgain(page)
    await expect(button(page, 'Publish profile')).toBeVisible()
    const saved = page.waitForRequest((req) => req.url().endsWith('/api/v1/me') && req.method() === 'PATCH')
    await button(page, 'Save changes').click()
    const payload = await saved
    await expect(page.getByText('Profile saved', { exact: true })).toBeVisible()
    expect(payload.postDataJSON()).not.toHaveProperty('published')
    expect(payload.headers()['x-featfolk-actor']).toBe((await state(page)).me?.id)
    expect((await state(page)).me).toMatchObject({
      published: false,
      bio: 'Draft visible to the editor only',
    })
    const visitor = await request.get('/api/v1/state')
    expect((await visitor.json()).data.profiles).toEqual([])
  } finally {
    await settings.close()
  }
})

test('an account change in another tab clears private forms and one-use codes', async ({ page }) => {
  const password = randomBytes(16).toString('hex')
  await join(page, 'creator', 'Ria Pai', 'ria@example.test', password)
  const editor = await page.context().newPage()
  const other = await page.context().newPage()
  try {
    await editor.goto('/workspace/profile')
    await field(editor, 'About').fill('My private unfinished draft')
    await page.goto('/settings')
    await button(page, 'Create recovery code').click()
    await field(page, 'Your current password').fill(password)
    await button(page, 'Create code').click()
    const revealed = page.getByRole('group', { name: 'Recovery code' })
    await expect(revealed).toBeVisible()
    // Switch the cookie between refreshes without navigating either open form.
    const switched = await other.request.post('/api/v1/auth/register', {
      headers: { 'X-Featfolk': '1' },
      data: {
        role: 'creator',
        name: 'Deep Das',
        email: 'deep@example.test',
        password: randomBytes(16).toString('hex'),
      },
    })
    expect(switched.status()).toBe(201)
    await focusAgain(page)
    await expect(page.getByText('deep@example.test')).toBeVisible()
    await expect(revealed).toHaveCount(0)
    await focusAgain(editor)
    await expect(field(editor, 'Name')).toHaveValue('Deep Das')
    await expect(field(editor, 'About')).toHaveValue('')
  } finally {
    await other.close()
    await editor.close()
  }
})

test('two new members negotiate an international project without prefilled profiles or saved sessions', async ({
  page,
  browser,
  baseURL,
}) => {
  const creator = await secondMember(browser, baseURL)
  try {
    const secret = randomBytes(16).toString('hex')
    await join(page, 'brand', 'Copper Ink', 'studio@example.test', secret)
    await expect(page.getByRole('link', { name: 'Post a brief' })).toBeVisible()
    await page.goto('/workspace/profile')
    await field(page, 'Website').fill('https://example.org/copper')
    await button(page, 'Save changes').click()
    await expect(page.getByText('Profile saved').first()).toBeVisible()
    await creator.setViewportSize({ width: 390, height: 844 })
    await join(creator, 'creator', 'Selvi Das', 'artist@example.test', randomBytes(16).toString('hex'))
    await creator.goto('/brands')
    await creator
      .getByRole('link', { name: /Copper Ink/ })
      .first()
      .click()
    await expect(creator.getByRole('link', { name: 'Pitch Copper Ink' })).toBeVisible()
    await expect(creator.locator('a[href="https://example.org/copper"]')).toHaveCount(1)
    await page.goto('/creators')
    await field(page, 'Language').selectOption('Tamil')
    await page
      .getByRole('link', { name: /Selvi Das/ })
      .first()
      .click()
    await page.getByRole('link', { name: 'Make Selvi an offer' }).click()
    await field(page, 'Title').fill('Notebook cover commission')
    await field(page, 'Message').fill('Are you available to illustrate the July launch?')
    await field(page, 'Fee').fill('325.50')
    await field(page, 'Currency').selectOption('SGD')
    await field(page, 'When it’s paid').fill('By bank transfer within 7 days of approval')
    await field(page, 'The work').fill('One original wraparound cover illustration.')
    await field(page, 'Usage rights').fill('One print run of 500 books in Singapore.')
    await field(page, 'Due').fill('2035-07-01')
    await button(page, 'Send offer').click()
    await expect(page).toHaveURL(/\/inbox\/c_/)
    await creator.goto('/inbox')
    await creator
      .getByRole('link', { name: /Notebook cover commission/ })
      .first()
      .click()
    await expect(creator.getByText(/325\.5/).first()).toBeVisible()
    await approve(creator)
    const { collabs, profiles } = await state(page)
    expect(profiles).toHaveLength(2)
    expect(collabs[0]).toMatchObject({
      stage: 'active',
      terms: { currency: 'SGD', fee: 325.5, mode: 'paid' },
    })
    expect(await state(creator)).toMatchObject({ demoEnabled: false })
    const event = creator.waitForEvent('download')
    await creator.getByRole('link', { name: /Add due date to calendar/ }).click()
    const file = await event
    expect(file.suggestedFilename()).toBe('featfolk-deadline.ics')
    const sheet = await readFile(await file.path(), 'utf8')
    expect(sheet).toContain('DTSTART;VALUE=DATE:20350701')
    expect(sheet).not.toContain('SGD')
    expect(sheet).not.toContain('VALARM')
    const record = creator.getByRole('button', { name: 'Print or save this record' })
    await expect(record).toBeVisible()
    await creator.emulateMedia({ media: 'print' })
    await expect(creator.getByText('What you agreed')).toBeVisible()
    await expect(creator.getByText('One print run of 500 books in Singapore.').first()).toBeVisible()
    await expect(record).toBeHidden()
    await page.goto('/settings')
    await button(page, 'Log out').first().click()
    await expect(page).toHaveURL(/\/$/)
    await page.goto('/creator/login')
    await field(page, 'Email').fill('studio@example.test')
    await field(page, 'Password').fill(secret)
    await button(page, 'Log in').click()
    await expect(page.getByText('Check your email, password and account type.').first()).toBeVisible()
    await page.goto('/brand/login')
    await field(page, 'Email').fill('studio@example.test')
    await field(page, 'Password').fill(secret)
    await button(page, 'Log in').click()
    await expect(page).toHaveURL(/\/workspace$/)
    await expect(page.getByRole('link', { name: /Notebook cover commission/ }).first()).toBeVisible()
  } finally {
    await creator.close()
  }
})

test.describe('Private records and recovery', () => {
  test('a member can save a one-use code, export their own account and return after resetting their password', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    const email = 'radha@example.test'
    const password = randomBytes(16).toString('hex')
    await join(page, 'creator', 'Radha Sen', email, password)
    await page.goto('/settings')
    await button(page, 'Create recovery code').click()
    await field(page, 'Your current password').fill(password)
    await button(page, 'Create code').click()
    const revealed = page.getByRole('group', { name: 'Recovery code' })
    await expect(revealed).toBeVisible()
    const code = (await revealed.textContent())!.trim()
    expect(code).toMatch(/^([A-F0-9]{4}-){7}[A-F0-9]{4}$/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
    await button(page, 'I’ve saved it').click()
    await expect(revealed).toBeHidden()
    await expect(button(page, 'Replace recovery code')).toBeVisible()
    await button(page, 'Download your data').click()
    await field(page, 'Your current password').fill(password)
    const event = page.waitForEvent('download')
    await button(page, 'Download file').click()
    const file = await event
    expect(file.suggestedFilename()).toMatch(/^featfolk-account-.*\.json$/)
    const data = await readFile(await file.path(), 'utf8')
    expect(JSON.parse(data)).toMatchObject({
      format: 'featfolk-account-v1',
      email,
      profile: { name: 'Radha Sen' },
    })
    expect(data).not.toContain(code)
    expect(data).not.toContain(password)
    await button(page, 'Log out').first().click()
    await expect(page).toHaveURL(/\/$/)
    await page.goto('/creator/login')
    await page.getByRole('link', { name: 'Forgot password?' }).click()
    await expect(page.getByRole('heading', { name: 'Reset your creator password' })).toBeVisible()
    const newPassword = randomBytes(18).toString('hex')
    await field(page, 'Email').fill(email)
    await expect(field(page, 'Email')).toHaveValue(email)
    await field(page, 'Recovery code').fill(code.toLowerCase().replaceAll('-', ' '))
    await field(page, 'New password').fill(newPassword)
    await expect(field(page, 'Email')).toHaveValue(email)
    await button(page, 'Set new password').click()
    await expect(revealed).toBeVisible()
    expect((await revealed.textContent())!.trim()).not.toBe(code)
    expect(page.url()).not.toContain(code)
    expect((await state(page)).me).toBeNull()
    await page.getByRole('link', { name: 'feat.folk home' }).click()
    await expect(page.getByRole('dialog', { name: 'Leave without your code?' })).toBeVisible()
    await button(page, 'Stay here').click()
    await expect(revealed).toBeVisible()
    await button(page, 'I’ve saved it, log in').click()
    await expect(page).toHaveURL(/\/creator\/login$/)
    await expect(page.getByRole('heading', { name: 'Creator login' })).toBeVisible()
    await field(page, 'Email').fill(email)
    await field(page, 'Password').fill(newPassword)
    await button(page, 'Log in').click()
    await expect(page).toHaveURL(/\/workspace$/)
    expect((await state(page)).me?.name).toBe('Radha Sen')
  })
})
