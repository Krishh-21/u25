import { expect } from '@playwright/test'
import { test, enrol, login, consent, isolate } from './launch.ts'
import { approve, confirmReceipt, field, button, state } from './setup.ts'
import { secret } from '../launch-fixture.ts'

test.describe.configure({ timeout: 90_000 })
test.use({ actionTimeout: 12_000, trace: 'off', screenshot: 'off', video: 'off', ignoreHTTPSErrors: true })

test('HTTPS email verification, recovery from another device, privacy case and closure', async ({
  site,
  page,
  browser,
}) => {
  const first = await isolate(page.context(), site)
  await page.setViewportSize({ width: 390, height: 845 })
  const account = await enrol(page, site, 'creator')
  const snapshot = await state(page)
  expect(snapshot).toMatchObject({
    demoEnabled: false,
    emailVerified: true,
    termsAccepted: true,
    me: { published: true },
  })
  const cookies = await page.context().cookies()
  const session = cookies.find((c) => c.name === '__Host-featfolk')
  expect(Boolean(session?.httpOnly && session.secure && session.sameSite === 'Lax')).toBe(true)
  const other = await browser.newContext({
    baseURL: site.origin,
    ignoreHTTPSErrors: true,
    reducedMotion: 'reduce',
  })
  const second = await isolate(other, site)
  try {
    const device = await other.newPage()
    await device.goto('/creator/recover')
    await field(device, 'Email').fill(account.email)
    await button(device, 'Email me a code').click()
    await field(device, 'Eight-digit code').fill(await site.mailCode(account.email, 'reset'))
    const password = secret()
    await field(device, 'New password').fill(password)
    await button(device, 'Set new password').click()
    await expect(device).toHaveURL(/\/creator\/login/)
    expect((await state(page)).me).toBeNull()
    await login(device, { ...account, password })
    await expect(device).toHaveURL(/\/workspace$/)
    await device.goto('/support?topic=privacy')
    await field(device, 'What do you need?').fill('Please confirm how to update my public links.')
    await button(device, 'Send to support').click()
    await expect(
      device
        .getByRole('list', { name: 'Your cases' })
        .getByText('Please confirm how to update my public links.'),
    ).toBeVisible()
    const item = (await state(device)).cases![0]
    const answer = 'Use the links section of the profile editor.'
    await site.operation('trust', 'answer', item.id, answer)
    await device.reload()
    await expect(device.getByText(answer)).toBeVisible()
    await device.goto('/settings')
    await button(device, 'Close account').click()
    await field(device, 'Your current password').fill(password)
    await consent(device, /understand that closing is permanent/)
    await button(device, 'Close account permanently').click()
    await expect(device.getByRole('heading', { name: 'Your account is closed' })).toBeVisible()
    expect((await state(device)).me).toBeNull()
    expect((await state(page)).profiles).toHaveLength(0)
    expect([...first.errors, ...second.errors]).toEqual([])
  } finally {
    await other.close()
  }
})

test('a signed-in recovery requires logout and a second window signing in clears the replacement code', async ({
  site,
  page,
}) => {
  const checks = await isolate(page.context(), site)
  const user = await enrol(page, site, 'creator')
  await page.goto('/settings')
  await button(page, 'Create recovery code').click()
  await field(page, 'Your current password').fill(user.password)
  await button(page, 'Create code').click()
  const revealed = page.getByRole('group', { name: 'Recovery code' })
  await expect(revealed).toBeVisible()
  const code = (await revealed.textContent())!.trim()
  await button(page, 'I’ve saved it').click()
  await expect(revealed).toBeHidden()
  await page.goto('/creator/recover')
  await page.getByRole('radio', { name: 'Use a saved code' }).check()
  await expect(field(page, 'Recovery code')).toHaveCount(0)
  await button(page, 'Log out and continue').click()
  await field(page, 'Email').fill(user.email)
  await field(page, 'Recovery code').fill(code)
  await field(page, 'New password').fill(secret())
  await button(page, 'Set new password').click()
  await expect(revealed).toBeVisible()
  const other = await page.context().newPage()
  try {
    await enrol(other, site, 'brand')
    // Do not refocus the first tab. A session signal should be enough.
    await expect.poll(async () => revealed.isVisible()).toBe(false)
    await expect(button(page, 'Log out and continue')).toBeVisible()
    await button(page, 'Log out and continue').click()
    await expect(button(page, 'Log out and continue')).toBeHidden()
    expect(await revealed.count()).toBe(0)
    expect(checks.errors).toEqual([])
  } finally {
    await other.close()
  }
})

test('a new policy preserves privacy controls until the member accepts', async ({ site, page }) => {
  const guard = await isolate(page.context(), site)
  await enrol(page, site, 'brand')
  // Leave first, so nothing the page is still loading meets the stopped server.
  await page.goto('about:blank')
  await site.restart('updated-release')
  await page.goto('/workspace')
  const dialog = page.getByRole('dialog', { name: 'Our terms have changed' })
  await expect(dialog).toBeVisible()
  await button(page, 'Hide profile').click()
  await expect.poll(async () => (await state(page)).me?.published).toBe(false)
  expect((await state(page)).termsAccepted).toBe(false)
  await consent(page, /18 or older/)
  await consent(page, /I accept the terms/)
  await button(page, 'Agree and continue').click()
  await expect(dialog).toBeHidden()
  expect((await state(page)).termsAccepted).toBe(true)
  expect(guard.errors).toEqual([])
})

test('profile proof, negotiated fee, hosted checkout, settlement and explicit maker receipt', async ({
  site,
  page,
  browser,
}) => {
  const maker = await isolate(page.context(), site)
  const context = await browser.newContext({
    baseURL: site.origin,
    ignoreHTTPSErrors: true,
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 850 },
    timezoneId: 'Asia/Kolkata',
  })
  const sponsor = await isolate(context, site)
  try {
    const brand = await context.newPage()
    await enrol(page, site, 'creator')
    await page.goto('/workspace/profile')
    await field(page, 'Web link 1').fill('https://work.example.test/illustrations')
    await button(page, 'Save changes').click()
    await expect(page.getByText('Profile saved', { exact: true })).toBeVisible()
    await page.goto('/settings')
    await button(page, 'Request a check').click()
    await expect(page.getByText('Waiting for review', { exact: true })).toBeVisible()
    const entry = await state(page)
    expect(Boolean(entry.check?.proof)).toBe(true)
    await site.operation('trust', 'approve', entry.check!.id, entry.check!.proof!)
    await site.operation('payments', 'link', entry.me!.id, site.payment.account, site.payment.product)
    await page.reload()
    await expect(page.getByText('A payment account is linked.')).toBeVisible()
    await enrol(brand, site, 'brand')
    await brand.goto('/p/' + entry.me!.handle)
    await expect(brand.getByText('Name and link checked', { exact: true })).toBeVisible()
    expect(JSON.stringify(await state(brand)).includes(entry.check!.proof!)).toBe(false)
    await brand.getByRole('link', { name: /^Make .* an offer$/ }).click()
    await field(brand, 'Title').fill('Illustrated stationery cover')
    await field(brand, 'Message').fill('Can we commission the next notebook cover?')
    await field(brand, 'Fee').fill('8000')
    await field(brand, 'Currency').selectOption('INR')
    await field(brand, 'When it’s paid').fill('After work is approved')
    await field(brand, 'The work').fill('One wraparound notebook cover')
    await field(brand, 'Usage rights').fill('One print run of 500 copies')
    await field(brand, 'Due').fill('2035-07-01')
    await button(brand, 'Send offer').click()
    await expect(brand).toHaveURL(/\/inbox\/c_/)
    const thread = brand.url()
    await page.goto(thread)
    await approve(page)
    await button(page, 'Share the work').click()
    await field(page, 'Link to the work').fill('https://work.example.test/cover')
    await button(page, 'Send work').click()
    await expect(button(page, 'Send work')).toBeHidden()
    await brand.reload()
    await button(brand, 'Approve work').click()
    await button(brand, 'Yes, approve').click()
    await brand.getByRole('button', { name: /Make a test payment of .*8,000/ }).click()
    await button(brand, 'Continue to Razorpay').click()
    await expect(brand.getByRole('heading', { name: 'Isolated test checkout' })).toBeVisible()
    expect(sponsor.external).toEqual(['checkout'])
    expect(site.payment.attempts()).toBe(1)
    await page.reload()
    const record = (await state(page)).collabs[0].payment!
    expect(record.status).toBe('open')
    await expect(button(page, 'I received the payment')).not.toBeVisible()
    await brand.goto('/api/v1/payments/return/' + record.reference + '?razorpay_payment_link_status=paid')
    await expect(brand).toHaveURL(thread)
    expect((await state(brand)).collabs[0].payment?.status).toBe('open')
    site.payment.settle()
    await button(brand, 'Check payment status').click()
    const panel = brand.getByRole('region', { name: 'Fee payment' })
    await expect(panel.getByText('Settled by Razorpay', { exact: true })).toBeVisible()
    expect((await state(brand)).collabs[0].cashReceived).toBe(false)
    await page.reload()
    await confirmReceipt(page, 'payment')
    await expect.poll(async () => (await state(brand)).collabs[0].cashReceived).toBe(true)
    await brand.reload()
    await brand.emulateMedia({ media: 'print' })
    const fee = brand.getByRole('region', { name: 'Fee record' })
    await expect(fee).toBeVisible()
    await expect(fee.getByText(record.reference)).toBeVisible()
    await expect(fee.getByText(/Confirmed by Test illustrator/)).toBeVisible()
    expect([...maker.errors, ...sponsor.errors]).toEqual([])
  } finally {
    await context.close()
  }
})
