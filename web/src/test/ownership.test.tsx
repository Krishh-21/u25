// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { Snapshot } from '../../../shared/contracts.ts'
import { cafe, fail, mira, open, person, released, server, site, snapshot } from './kit.test.util.tsx'

const guest = (over: Partial<Snapshot> = {}): Partial<Snapshot> => ({ site, demoEnabled: false, ...over })
const member = { ...mira, demo: false }
const longEnough = 'a calm river stone'
const stored = () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state])
const adult = 'I’m 18 or older'
const accept = 'I accept the terms and have read the privacy notice'

async function sendCode(user: UserEvent, email = ' nila@example.test ') {
  server.on('POST auth/email-code', () => ({ requested: true }))
  await user.type(await screen.findByLabelText('Email'), email)
  await user.click(screen.getByRole('button', { name: 'Email me a code' }))
  return screen.findByLabelText('Eight-digit code')
}
async function focusWindow() {
  const reads = server.sent('GET state').length
  fireEvent(window, new Event('focus'))
  await waitFor(() => expect(server.sent('GET state').length).toBeGreaterThan(reads))
}

describe('joining a released site', () => {
  for (const [role, label] of [['creator', 'Your name'], ['brand', 'Brand name']] as const) {
    it(`confirms the email before a ${role} account exists`, async () => {
      const { user, at } = open(`/${role}/signup?next=/p/tara`, guest())
      const field = await sendCode(user)
      expect(server.sent('POST auth/email-code')).toEqual([{ purpose: 'signup', role, email: 'nila@example.test' }])
      expect(field).toHaveFocus()
      expect(field).toHaveAttribute('autocomplete', 'one-time-code')
      expect(field).toHaveAttribute('inputmode', 'numeric')
      // The same words whether or not the address already has an account.
      expect(screen.getByText(/If nila@example\.test can be used here, a code is on its way/)).toBeInTheDocument()

      server.on('POST auth/register', () => snapshot(released({ me: person('nila', { role, demo: false, published: false, headline: '' }) })))
      await user.type(field, '1234 5678')
      await user.type(screen.getByLabelText(label), 'Nila Das')
      await user.type(screen.getByLabelText('Password'), longEnough)
      await user.click(screen.getByRole('checkbox', { name: adult }))
      await user.click(screen.getByRole('checkbox', { name: accept }))
      await user.click(screen.getByRole('button', { name: 'Create account' }))
      await waitFor(() => expect(at()).toBe('/onboarding?next=%2Fp%2Ftara'))
      expect(server.sent('POST auth/register')).toEqual([{
        role, email: 'nila@example.test', name: 'Nila Das', password: longEnough, emailCode: '12345678', adult: true, policyVersion: '2026-12',
      }])
      expect(stored()).not.toMatch(/12345678|calm river/)
    })
  }

  it('explains every missing part and starts at the first', async () => {
    const { user } = open('/creator/signup', guest())
    await user.click(await screen.findByRole('button', { name: 'Email me a code' }))
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(/valid email/)
    expect(server.sent('POST auth/email-code')).toEqual([])
    const field = await sendCode(user)
    await user.type(field, '1234')
    await user.type(screen.getByLabelText('Password'), 'fourteen chars')
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(field).toHaveAccessibleDescription(/eight digits/)
    expect(screen.getByLabelText('Your name')).toHaveAccessibleDescription(/at least 2/)
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/at least 15/)
    expect(screen.getByRole('checkbox', { name: adult })).toHaveAccessibleDescription(/18 or older/)
    expect(screen.getByRole('checkbox', { name: accept })).toHaveAccessibleDescription(/accept the terms/)
    await waitFor(() => expect(field).toHaveFocus())
    expect(server.sent('POST auth/register')).toEqual([])
  })

  it('links the terms and the privacy notice without losing the form', async () => {
    const { user } = open('/brand/signup', guest())
    await sendCode(user)
    for (const [name, href] of [[/Read the terms/, '/terms'], [/Read the privacy notice/, '/privacy']] as const) {
      const link = screen.getByRole('link', { name })
      expect(link).toHaveAttribute('href', href)
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
      expect(link).toHaveAccessibleName(/new tab/)
    }
  })

  it('drops the code when the email changes, and keeps the rest', async () => {
    const { user } = open('/creator/signup', guest())
    await user.type(await sendCode(user, 'one@example.test'), '12345678')
    await user.type(screen.getByLabelText('Your name'), 'Nila Das')
    await user.click(screen.getByRole('button', { name: 'Use a different email' }))
    const email = screen.getByLabelText('Email')
    expect(email).toHaveValue('one@example.test')
    expect(email).toHaveFocus()
    await user.clear(email)
    const field = await sendCode(user, 'two@example.test')
    expect(field).toHaveValue('')
    expect(screen.getByLabelText('Your name')).toHaveValue('Nila Das')
    expect(server.sent('POST auth/email-code')).toHaveLength(2)
  })

  it('drops everything when the role changes', async () => {
    const { user, at } = open('/creator/signup', guest())
    await user.type(await sendCode(user), '12345678')
    await user.click(screen.getByRole('link', { name: 'I’m a brand instead' }))
    expect(at()).toBe('/brand/signup')
    expect(await screen.findByLabelText('Email')).toHaveValue('')
    expect(screen.queryByLabelText('Eight-digit code')).toBeNull()
  })

  it('waits a minute before another code, then says when one is too old', async () => {
    const { user } = open('/creator/signup', guest())
    await sendCode(user)
    const again = screen.getByRole('button', { name: 'Send a new code' })
    expect(again).toBeDisabled()
    expect(screen.getByText(/another in \d+ seconds?/)).toBeInTheDocument()
    const sentAt = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(sentAt + 61_000)
    await waitFor(() => expect(again).toBeEnabled())
    clock.mockReturnValue(sentAt + 601_000)
    expect(await screen.findByText(/more than ten minutes old/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Eight-digit code'), '123')
    await user.click(again)
    await waitFor(() => expect(server.sent('POST auth/email-code')).toHaveLength(2))
    // A repeat request says no more about the address than the first one did.
    expect(await screen.findByText(/If nila@example\.test can be used here, a new code is on its way/)).toBeInTheDocument()
    expect(screen.getByLabelText('Eight-digit code')).toHaveValue('')
    expect(again).toBeDisabled()
    clock.mockRestore()
  })

  it.each(['/creator/signup', '/creator/recover'])('explains a slow code on %s without revealing who has an account', async path => {
    const { user } = open(path, guest())
    await sendCode(user)
    const summary = screen.getByText('Code not here yet?')
    const help = summary.closest('details')!
    expect(help).not.toHaveAttribute('open')
    await user.click(summary)
    expect(help).toHaveAttribute('open')
    expect(help).toHaveTextContent(/once a minute, up to five times an hour/)
    expect(help).toHaveTextContent(/use the newest/)
    expect(help).toHaveTextContent(/can’t say here whether/)
    expect(help).toHaveTextContent(/Never send your password or a code/)
    expect(within(help).getByRole('link', { name: site.supportEmail })).toHaveAttribute('href', `mailto:${site.supportEmail}`)
  })

  it('returns to the same address inside a minute without asking twice', async () => {
    const { user } = open('/creator/signup', guest())
    await sendCode(user)
    await user.click(screen.getByRole('button', { name: 'Use a different email' }))
    await user.click(screen.getByRole('button', { name: 'Email me a code' }))
    expect(await screen.findByLabelText('Eight-digit code')).toBeInTheDocument()
    expect(server.sent('POST auth/email-code')).toHaveLength(1)
  })

  it('lets someone whose tab reloaded use the code they already have', async () => {
    const { user } = open('/creator/signup', guest())
    await user.click(await screen.findByRole('button', { name: 'I already have a code' }))
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(/valid email/)
    await user.type(screen.getByLabelText('Email'), 'nila@example.test')
    await user.click(screen.getByRole('button', { name: 'I already have a code' }))
    expect(await screen.findByLabelText('Eight-digit code')).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Send a new code' })).toBeEnabled()
    expect(server.sent('POST auth/email-code')).toEqual([])
  })

  it('shows why a code could not be sent, or was refused, and keeps the draft', async () => {
    const { user } = open('/creator/signup', guest())
    server.on('POST auth/email-code', () => fail(429, 'WAIT', 'Wait a minute before asking again.'))
    await user.type(await screen.findByLabelText('Email'), 'nila@example.test')
    await user.click(screen.getByRole('button', { name: 'Email me a code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Wait a minute before asking again.')
    await user.click(screen.getByRole('button', { name: 'I already have a code' }))
    await user.click(await screen.findByRole('button', { name: 'Send a new code' }))
    expect(await screen.findByText('Wait a minute before asking again.')).toBeInTheDocument()
    server.on('POST auth/register', () => fail(400, 'CODE', 'That code did not work.'))
    await user.type(screen.getByLabelText('Eight-digit code'), '87654321')
    await user.type(screen.getByLabelText('Your name'), 'Nila Das')
    await user.type(screen.getByLabelText('Password'), longEnough)
    await user.click(screen.getByRole('checkbox', { name: adult }))
    await user.click(screen.getByRole('checkbox', { name: accept }))
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('That code did not work.')).toBeInTheDocument()
    expect(screen.getByLabelText('Password')).toHaveValue(longEnough)
  })

  it('asks again when the terms change before the account is created', async () => {
    const { user } = open('/creator/signup', guest())
    await sendCode(user)
    const box = screen.getByRole('checkbox', { name: accept })
    await user.click(box)
    expect(box).toBeChecked()
    server.state = snapshot(guest({ site: { ...site, policyVersion: '2027-01' } }))
    await focusWindow()
    await waitFor(() => expect(box).not.toBeChecked())
    expect(screen.getByText(/version 2027-01/i)).toBeInTheDocument()
  })

  it('can show a long password while it is typed, and never cuts one short', async () => {
    const { user } = open('/creator/signup', guest())
    await sendCode(user)
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('checkbox', { name: 'Show characters' }))
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text')
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'x'.repeat(129) } })
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    expect(screen.getByLabelText('Password')).toHaveValue('x'.repeat(129))
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription(/at most 128/)
  })

  it('never offers sample people', async () => {
    open('/creator/login', guest({ demoEnabled: true, demoOptions: [mira] }))
    await screen.findByLabelText('Email')
    expect(screen.queryByRole('button', { name: /Mira Rao/ })).toBeNull()
  })
})

describe('getting back in', () => {
  it('still takes an older, shorter password at login', async () => {
    const { user, at } = open('/creator/login', guest())
    server.on('POST auth/login', () => snapshot(released({ me: member })))
    await user.type(await screen.findByLabelText('Email'), 'mira@example.test')
    await user.type(screen.getByLabelText('Password'), 'short one')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    await waitFor(() => expect(at()).toBe('/workspace'))
  })

  it('sends a member with an unconfirmed email to the email reset', async () => {
    const { user, at } = open('/brand/login?next=/p/tara', guest())
    server.on('POST auth/login', () => fail(403, 'EMAIL_REQUIRED', 'Confirm your email first.'))
    await user.type(await screen.findByLabelText('Email'), 'cafe@example.test')
    await user.type(screen.getByLabelText('Password'), 'long password')
    await user.click(screen.getByRole('button', { name: 'Log in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Confirm your email first.')
    expect(screen.getByText(/in this browser within 15 minutes, before you log in again/)).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Confirm by email' }))
    expect(at()).toBe('/brand/recover?next=%2Fp%2Ftara')
    expect(await screen.findByRole('radio', { name: 'Send me a code' })).toBeChecked()
  })

  it('tells an older member without their password to ask support', async () => {
    open('/creator/recover', guest())
    const help = await screen.findByText(/Joined before Featfolk confirmed emails/)
    expect(help).toHaveTextContent(/Log in with your old password first/)
    expect(help).toHaveTextContent(/Don’t include a password or code/)
    expect(within(help).getByRole('link', { name: site.supportEmail })).toHaveAttribute('href', `mailto:${site.supportEmail}`)
  })

  it('resets with an emailed code and returns to the same login', async () => {
    const { user, at } = open('/brand/recover?next=/p/tara', guest())
    const field = await sendCode(user, 'cafe@example.test')
    expect(server.sent('POST auth/email-code')).toEqual([{ purpose: 'reset', role: 'brand', email: 'cafe@example.test' }])
    await user.click(screen.getByRole('button', { name: 'Set new password' }))
    expect(field).toHaveAccessibleDescription(/eight digits/)
    server.on('POST auth/reset-email', () => fail(400, 'CODE', 'That code did not work.'))
    await user.type(field, '12345678')
    await user.type(screen.getByLabelText('New password'), longEnough)
    await user.click(screen.getByRole('button', { name: 'Set new password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That code did not work.')
    server.on('POST auth/reset-email', () => ({ changed: true }))
    await user.click(screen.getByRole('button', { name: 'Set new password' }))
    await waitFor(() => expect(at()).toBe('/brand/login?next=%2Fp%2Ftara'))
    expect(await screen.findByText(/Password changed\. You’re logged out everywhere/)).toBeInTheDocument()
    expect(server.sent('POST auth/reset-email').at(-1)).toEqual({ role: 'brand', email: 'cafe@example.test', code: '12345678', password: longEnough })
    expect(stored()).not.toMatch(/12345678|calm river/)
  })

  it('keeps the saved code as another way in, with the longer password', async () => {
    const { user } = open('/creator/recover', guest())
    await user.click(await screen.findByRole('radio', { name: 'Use a saved code' }))
    await user.type(screen.getByLabelText('New password'), 'fourteen chars')
    await user.click(screen.getByRole('button', { name: 'Set new password' }))
    expect(screen.getByLabelText('New password')).toHaveAccessibleDescription(/at least 15/)
    expect(screen.getByLabelText('Recovery code')).toHaveAccessibleDescription(/eight groups of four/)
    expect(screen.queryByText(/doesn’t send reset emails/)).toBeNull()
  })

  for (const role of ['creator', 'brand'] as const) {
    it.each([['Send me a code', 'Email me a code'], ['Use a saved code', 'Set new password']])(`asks a signed-in member to log out before a ${role} reset with “%s”`, async (way, next) => {
      const { user, at } = open(`/${role}/recover?next=/p/tara`, released({ me: role === 'creator' ? member : { ...cafe, demo: false } }))
      server.on('POST auth/logout', () => snapshot(guest()))
      await user.click(await screen.findByRole('radio', { name: way }))
      expect(screen.getByText(/You’re logged in as .+\. Log out first/)).toBeInTheDocument()
      for (const field of ['Email', 'Recovery code', 'New password']) expect(screen.queryByLabelText(field)).toBeNull()
      expect(screen.queryByRole('button', { name: next })).toBeNull()
      await user.click(screen.getByRole('button', { name: 'Log out and continue' }))
      // The choice they made survives, along with the role and the way back.
      expect(await screen.findByRole('button', { name: next })).toBeInTheDocument()
      expect(screen.getByLabelText('Email')).toHaveValue('')
      expect(screen.getByRole('radio', { name: way })).toBeChecked()
      expect(at()).toBe(`/${role}/recover?next=/p/tara`)
      expect(server.sent('POST auth/recover')).toEqual([])
    })
  }
})

/** jsdom has no layout, so this only guards the rules. Real widths are measured in the browser suite. */
it.each(['creator', 'brand'] as const)('lets a long support address wrap inside the %s reset page', async role => {
  const sheet = document.createElement('style')
  sheet.textContent = ['base', 'public'].map(name => readFileSync(`web/src/styles/${name}.css`, 'utf8')).join('\n')
  document.head.append(sheet)
  const supportEmail = `${'unbroken'.repeat(12)}@${'operator'.repeat(6)}.example`
  open(`/${role}/recover`, guest({ site: { ...site, supportEmail } }))
  const main = (await screen.findByRole('link', { name: supportEmail })).closest('.entry-main')!
  expect(getComputedStyle(main).overflowWrap).toBe('anywhere')
  for (const box of [main, main.querySelector('form')!]) expect(getComputedStyle(box).gridTemplateColumns).toBe('minmax(0, 1fr)')
  const columns = [...sheet.textContent.matchAll(/\.entry \{[^}]*grid-template-columns: ([^;]+);/g)].map(m => m[1])
  expect(columns).toEqual(['minmax(0, 5fr) minmax(0, 7fr)', 'minmax(0, 1fr)'])
  sheet.remove()
})

describe('terms that changed', () => {
  const behind = (over: Partial<Snapshot> = {}) => released({ me: member, termsAccepted: false, ...over })
  const gate = () => screen.findByRole('dialog', { name: 'Our terms have changed' })

  it('asks for a fresh yes and carries on where they were', async () => {
    const { user, at } = open('/saved', behind())
    const dialog = await gate()
    await user.click(within(dialog).getByRole('button', { name: 'Agree and continue' }))
    expect(within(dialog).getByRole('checkbox', { name: adult })).toHaveAccessibleDescription(/18 or older/)
    server.on('POST me/terms', () => fail(500, 'X', 'Could not save that.'))
    await user.click(within(dialog).getByRole('checkbox', { name: adult }))
    await user.click(within(dialog).getByRole('checkbox', { name: accept }))
    await user.click(within(dialog).getByRole('button', { name: 'Agree and continue' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not save that.')
    server.on('POST me/terms', () => ({ termsAccepted: true }))
    await user.click(within(dialog).getByRole('button', { name: 'Agree and continue' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(server.sent('POST me/terms').at(-1)).toEqual({ policyVersion: '2026-12', adult: true })
    expect(at()).toBe('/saved')
  })

  it('keeps the way out, support, download and closure open', async () => {
    const { user, at } = open('/workspace', behind())
    const dialog = await gate()
    // Only an answer closes it.
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(dialog).toHaveAttribute('open')
    expect(within(dialog).queryByRole('button', { name: 'Close' })).toBeNull()
    expect(within(dialog).getByRole('link', { name: site.supportEmail })).toHaveAttribute('href', `mailto:${site.supportEmail}`)
    expect(within(dialog).getByRole('button', { name: 'Download your data' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Close account' })).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Read the terms/ })).toBeInTheDocument()
    server.on('POST auth/logout', () => snapshot(guest()))
    await user.click(within(dialog).getByRole('button', { name: 'Log out' }))
    await waitFor(() => expect(at()).toBe('/'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('hides a public profile without accepting anything', async () => {
    const { user } = open('/workspace', behind())
    const dialog = await gate()
    server.on('PATCH me', () => ({ me: { ...member, published: false } }))
    await user.click(within(dialog).getByRole('button', { name: 'Hide profile' }))
    expect(await within(dialog).findByText(/Your profile is hidden/)).toHaveFocus()
    expect(within(dialog).queryByRole('button', { name: 'Hide profile' })).toBeNull()
    expect(server.sent('PATCH me')).toEqual([{ published: false }])
    expect(server.sent('POST me/terms')).toEqual([])
    expect(dialog).toHaveAttribute('open')
  })
  it('says when hiding fails, where it can be seen, and skips it for private profiles', async () => {
    const view = open('/workspace', behind())
    server.on('PATCH me', () => fail(500, 'X', 'Could not hide that.'))
    await view.user.click(within(await gate()).getByRole('button', { name: 'Hide profile' }))
    expect(await within(await gate()).findByRole('alert')).toHaveTextContent('Could not hide that.')
    view.unmount()
    open('/workspace', behind({ me: { ...member, published: false } }))
    expect(within(await gate()).queryByRole('button', { name: 'Hide profile' })).toBeNull()
  })

  it.each(['/terms', '/privacy'])('leaves %s readable', async path => {
    open(path, behind())
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not throw away a draft when it appears mid-edit', async () => {
    const { user } = open('/workspace/profile', released({ me: member }))
    await user.type(await screen.findByLabelText('About'), ' half a thought')
    server.state = { ...server.state, termsAccepted: false }
    await focusWindow()
    const dialog = await gate()
    server.on('POST me/terms', () => ({ termsAccepted: true }))
    await user.click(within(dialog).getByRole('checkbox', { name: adult }))
    await user.click(within(dialog).getByRole('checkbox', { name: accept }))
    await user.click(within(dialog).getByRole('button', { name: 'Agree and continue' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByLabelText('About')).toHaveValue('Mira Rao bio half a thought')
  })

  it('never appears without a site or for a guest', async () => {
    const demo = open('/workspace', { me: member, termsAccepted: false })
    await screen.findByRole('heading', { name: 'Hey, Mira' })
    expect(screen.queryByRole('dialog')).toBeNull()
    demo.unmount()
    open('/creators', guest({ termsAccepted: false }))
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('account settings on a released site', () => {
  it('shows a confirmed mailbox, and asks for the longer password', async () => {
    const { user } = open('/settings', released({ me: member }))
    expect(await screen.findByText(/Email confirmed/)).toBeInTheDocument()
    expect(screen.queryByText(/doesn’t send reset emails/)).toBeNull()
    await user.type(screen.getByLabelText('Current password'), 'old')
    await user.type(screen.getByLabelText('New password'), 'fourteen chars')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByLabelText('New password')).toHaveAccessibleDescription(/at least 15/)
    server.on('PUT auth/password', () => ({}))
    await user.type(screen.getByLabelText('New password'), ' and more')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByText('Password changed')).toBeInTheDocument()
    expect(server.sent('PUT auth/password')).toEqual([{ current: 'old', password: 'fourteen chars and more' }])
  })
  it('says how to confirm an unconfirmed mailbox', async () => {
    open('/settings', released({ me: member, emailVerified: false }))
    expect(await screen.findByText(/Email not confirmed/)).toBeInTheDocument()
  })
  it('refreshes a page the browser restores from memory', async () => {
    open('/settings', released({ me: member }))
    await screen.findByRole('heading', { name: 'Settings' })
    const reads = server.sent('GET state').length
    server.state = snapshot(released({ me: { ...cafe, demo: false } }))
    const back = new Event('pageshow')
    Object.assign(back, { persisted: true })
    await act(async () => { window.dispatchEvent(back) })
    await waitFor(() => expect(server.sent('GET state').length).toBeGreaterThan(reads))
    expect(await screen.findByText('cafe@example.test')).toBeInTheDocument()
  })
})
