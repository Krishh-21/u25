// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProfileFields, Snapshot } from '../../../shared/contracts.ts'
import { cafe, collab, fail, mira, open, released, server, site, snapshot, tara, terms } from './kit.test.util.tsx'

const code = '0123-4567-89AB-CDEF-0123-4567-89AB-CDEF'
const a = { ...mira, demo: false }
const b = { ...tara, demo: false }

/** Another tab changed something, then this one came back into view. */
async function returnTo(state: Partial<Snapshot>) {
  server.state = snapshot(state)
  const reads = server.sent('GET state').length
  fireEvent(window, new Event('focus'))
  await waitFor(() => expect(server.sent('GET state').length).toBeGreaterThan(reads))
}
const applyEdits = () => server.on<Partial<ProfileFields>>('PATCH me', body => ({ me: { ...server.state.me!, ...body } }))

describe('a profile changed in another tab', () => {
  it('saves only what was edited here, so it can’t undo a newer choice', async () => {
    const { user } = open('/workspace/profile', { me: a })
    applyEdits()
    const name = await screen.findByLabelText('Name')
    await user.type(name, ' Jr')
    await returnTo({ me: { ...a, published: false, available: false, headline: 'Written elsewhere', startingFee: 900 } })
    expect(await screen.findByText(/^Private\./)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publish profile' })).toBeInTheDocument()
    expect(name).toHaveValue('Mira Rao Jr')
    expect(screen.getByLabelText('Headline')).toHaveValue('Written elsewhere')
    expect(screen.getByRole('checkbox', { name: /Taking direct requests/ })).not.toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Profile saved')).toBeInTheDocument()
    expect(server.sent('PATCH me')).toEqual([{ name: 'Mira Rao Jr' }])
    expect(server.state.me).toMatchObject({ published: false, available: false })
  })
  it('stays hidden even if this tab has not caught up', async () => {
    const { user } = open('/workspace/profile', { me: a })
    applyEdits()
    await user.type(await screen.findByLabelText('Name'), ' Jr')
    server.state = snapshot({ me: { ...a, published: false } })
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Profile saved')
    expect(server.state.me!.published).toBe(false)
    expect(screen.getByRole('button', { name: 'Publish profile' })).toBeInTheDocument()
  })
  it('hides at once without saving or losing an unfinished edit', async () => {
    const { user } = open('/workspace/profile', { me: a })
    applyEdits()
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.click(screen.getByRole('button', { name: 'Hide profile' }))
    expect(await screen.findByText('Your profile is hidden')).toBeInTheDocument()
    expect(server.sent('PATCH me')).toEqual([{ published: false }])
    expect(name).toHaveValue('')
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument()
  })
  it('keeps what is typed while a save is on its way', async () => {
    const { user } = open('/workspace/profile', { me: a })
    let release = () => {}
    server.on<Partial<ProfileFields>>('PATCH me', body => new Promise(resolve => { release = () => resolve({ me: { ...a, ...body } }) }))
    const name = await screen.findByLabelText('Name')
    await user.type(name, ' Jr')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await user.type(screen.getByLabelText('Headline'), ' and more')
    release()
    await screen.findByText('Profile saved')
    expect(screen.getByLabelText('Headline')).toHaveValue('Mira Rao makes things and more')
    expect(screen.getByText(/Unsaved changes/)).toBeInTheDocument()
  })
  it('sends nothing when nothing changed', async () => {
    const { user } = open('/workspace/profile', { me: a })
    await user.click(await screen.findByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Nothing to save yet')).toBeInTheDocument()
    expect(server.sent('PATCH me')).toEqual([])
  })
})

describe('a different account signed in from another tab', () => {
  it('drops the profile draft', async () => {
    const { user } = open('/workspace/profile', { me: a })
    await user.type(await screen.findByLabelText('Name'), ' private draft')
    await returnTo({ me: b })
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Tara Rao'))
    expect(screen.queryByText(/Unsaved changes/)).toBeNull()
  })
  it('drops typed passwords and an open recovery code', async () => {
    const { user } = open('/settings', { me: a })
    server.on('POST auth/recovery-code', () => ({ code }))
    await user.type(await screen.findByLabelText('Current password'), 'half typed')
    await user.click(screen.getByRole('button', { name: 'Create recovery code' }))
    await user.type(screen.getByLabelText('Your current password'), 'old password')
    await user.click(screen.getByRole('button', { name: 'Create code' }))
    await screen.findByRole('group', { name: 'Recovery code' })
    await returnTo({ me: b })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.body).not.toHaveTextContent(code)
    expect(screen.getByLabelText('Current password')).toHaveValue('')
  })
  it('drops a message draft in a shared conversation', async () => {
    const shared = collab('c1', { stage: 'active', recipientId: 'tara', terms: { ...terms, mode: 'unpaid' } })
    const { user } = open('/inbox/c1', { me: a, collabs: [shared] })
    await user.type(await screen.findByLabelText('Message'), 'for my eyes')
    await returnTo({ me: b, collabs: [shared] })
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue(''))
  })
  it('drops a half-written report on a public page', async () => {
    const { user } = open('/p/cafe', { me: a })
    await user.click(await screen.findByRole('button', { name: 'More options' }))
    await user.click(screen.getByRole('button', { name: 'Report' }))
    await user.type(await screen.findByLabelText('What happened?'), 'my private account of it')
    await returnTo({ me: b })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('clears notices meant for the last person', async () => {
    const { user } = open('/creators', { me: a })
    server.on('PUT saved/tara', () => fail(500, 'X', 'Could not save that.'))
    await user.click(await screen.findByRole('button', { name: 'Save Tara Rao' }))
    await screen.findByText('Could not save that.')
    await returnTo({ me: b })
    await waitFor(() => expect(screen.queryByText('Could not save that.')).toBeNull())
  })
  it('never sends what the last person had queued', async () => {
    const { user } = open('/creators', { me: a })
    let release = () => {}
    server.on('PUT saved/tara', () => new Promise(resolve => { release = () => resolve(snapshot({ me: { ...cafe, demo: false } })) }))
    await user.click(await screen.findByRole('button', { name: 'Save Tara Rao' }))
    await user.click(screen.getByRole('button', { name: 'Save Kabir Rao' }))
    release()
    await waitFor(() => expect(within(screen.getByRole('banner')).getByRole('button', { name: 'Account' })).toHaveTextContent('L'))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(server.sent('PUT saved/kabir')).toEqual([])
    expect(document.querySelector('.toasts')).toBeEmptyDOMElement()
  })
  it('does not hand over a download that finishes late', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x') as typeof URL.createObjectURL
    const { user } = open('/settings', { me: a })
    let release = () => {}
    server.on('POST me/export', () => new Promise(resolve => {
      release = () => resolve({
        format: 'featfolk-account-v1', exportedAt: '', email: 'mira@example.test', profile: a, briefs: [], collabs: [], saved: [], blocked: [], reports: [],
      })
    }))
    await user.click(await screen.findByRole('button', { name: 'Download your data' }))
    await user.type(screen.getByLabelText('Your current password'), 'old password')
    await user.click(screen.getByRole('button', { name: 'Download file' }))
    await returnTo({ me: b })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    release()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(screen.queryByText('Your download has started')).toBeNull()
  })
})

/** Guest or not, on a local copy or a released one, up to the moment the reset is sent. */
async function sendSavedCode(state: Partial<Snapshot>, path = '/creator/recover?next=/p/tara') {
  const view = open(path, state)
  if (state.site) await view.user.click(await screen.findByRole('radio', { name: 'Use a saved code' }))
  await view.user.type(await screen.findByLabelText('Email'), 'mira@example.test')
  await view.user.type(screen.getByLabelText('Recovery code'), spent)
  await view.user.type(screen.getByLabelText('New password'), 'another long password')
  await view.user.click(screen.getByRole('button', { name: 'Set new password' }))
  return view
}
const spent = 'AAAA-4567-89AB-CDEF-0123-4567-89AB-CDEF'
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 20)))
const nothingLeft = () => {
  expect(screen.queryByRole('group', { name: 'Recovery code' })).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Password changed' })).toBeNull()
  expect(document.body).not.toHaveTextContent(code)
}

describe('someone signing in while a password is being reset', () => {
  const copies = [
    ['a local copy', {}, {}],
    ['a released site', { site, demoEnabled: false }, released()],
  ] as const
  describe.each(copies)('on %s', (_, guest, signedIn) => {
    it('drops the new code at once, and logging out does not bring it back', async () => {
      server.on('POST auth/recover', () => ({ code }))
      const { at } = await sendSavedCode(guest)
      expect(await screen.findByRole('group', { name: 'Recovery code' })).toHaveTextContent(code)
      await returnTo({ ...signedIn, me: b })
      await waitFor(nothingLeft)
      expect(at()).toBe('/creator/recover?next=/p/tara')
      await returnTo(guest)
      expect(await screen.findByRole('link', { name: 'Join' })).toBeInTheDocument()
      nothingLeft()
      expect(screen.getByRole('link', { name: 'Back to login' })).toHaveAttribute('href', '/creator/login?next=%2Fp%2Ftara')
    })
    it('ignores an answer that arrives after they signed in, or after they left again', async () => {
      for (const last of [{ ...signedIn, me: b }, guest]) {
        let release = () => {}
        server.on('POST auth/recover', () => new Promise(resolve => { release = () => resolve({ code }) }))
        const view = await sendSavedCode(guest)
        await returnTo({ ...signedIn, me: b })
        await screen.findByRole('button', { name: 'Account' })
        await returnTo(last)
        if (!('me' in last)) await screen.findByRole('link', { name: 'Join' })
        release()
        await settle()
        nothingLeft()
        for (const field of screen.queryAllByLabelText(/Email|Recovery code|New password/)) if (field instanceof HTMLInputElement && field.type !== 'radio') expect(field).toHaveValue('')
        view.unmount()
      }
    })
    it('never shows the code when this tab only learns of them from the reset itself', async () => {
      server.on('POST auth/recover', () => {
        server.state = snapshot({ ...signedIn, me: b })
        return { code }
      })
      const seen: string[] = []
      const watch = new MutationObserver(() => { seen.push(document.body.textContent) })
      watch.observe(document.body, { childList: true, subtree: true, characterData: true })
      await sendSavedCode(guest)
      await screen.findByRole('button', { name: 'Account' })
      await settle()
      watch.disconnect()
      nothingLeft()
      expect(seen.some(text => text.includes(code))).toBe(false)
    })
  })
  it('still hands over the only copy of the code when the follow-up read fails', async () => {
    server.on('POST auth/recover', () => {
      server.on('GET state', () => fail(503, 'X', 'Not now.'))
      return { code }
    })
    await sendSavedCode({ site, demoEnabled: false })
    expect(await screen.findByRole('group', { name: 'Recovery code' })).toHaveTextContent(code)
  })
  it('drops the code when one member replaces another directly', async () => {
    server.on('POST auth/recover', () => ({ code }))
    await sendSavedCode({ me: a })
    expect(await screen.findByRole('group', { name: 'Recovery code' })).toHaveTextContent(code)
    await returnTo({ me: b })
    await waitFor(nothingLeft)
  })
  it('does not act on a late email reset under the new account', async () => {
    const { user, at } = open('/brand/recover?next=/p/tara', { site, demoEnabled: false })
    let release = () => {}
    server.on('POST auth/reset-email', () => new Promise(resolve => { release = () => resolve({ changed: true }) }))
    await user.type(await screen.findByLabelText('Email'), 'cafe@example.test')
    await user.click(screen.getByRole('button', { name: 'I already have a code' }))
    await user.type(await screen.findByLabelText('Eight-digit code'), '12345678')
    await user.type(screen.getByLabelText('New password'), 'a calm river stone')
    await user.click(screen.getByRole('button', { name: 'Set new password' }))
    await returnTo(released({ me: b }))
    expect(await screen.findByText(/You’re logged in as Tara Rao/)).toBeInTheDocument()
    release()
    await settle()
    expect(at()).toBe('/brand/recover?next=/p/tara')
    await returnTo({ site, demoEnabled: false })
    expect(await screen.findByLabelText('Email')).toHaveValue('')
  })
})

describe('a session change announced by another tab', () => {
  /** What another tab sends after its own login or logout. This one is never focused, shown or polled again. */
  async function announce(state: Partial<Snapshot>) {
    server.state = snapshot(state)
    const tab = new BroadcastChannel('featfolk-session')
    tab.postMessage('refresh')
    // Closing at once could drop the message.
    await settle()
    tab.close()
  }
  const guest = { site, demoEnabled: false }
  beforeEach(() => { vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden') })
  afterEach(() => { vi.restoreAllMocks() })

  it.each([['a local copy', {}, {}], ['a released site', guest, released()]])('clears a revealed code from a guest tab on %s', async (_, before, after) => {
    server.on('POST auth/recover', () => ({ code }))
    await sendSavedCode(before)
    expect(await screen.findByRole('group', { name: 'Recovery code' })).toHaveTextContent(code)
    await announce({ ...after, me: b })
    expect(await screen.findByRole('button', { name: 'Account' })).toBeInTheDocument()
    nothingLeft()
  })
  it('drops a half-typed login in a guest tab', async () => {
    const { user } = open('/creator/login', guest)
    await user.type(await screen.findByLabelText('Password'), 'half typed')
    await announce(released({ me: b }))
    expect(await screen.findByRole('button', { name: 'Account' })).toBeInTheDocument()
    expect(screen.queryByDisplayValue('half typed')).toBeNull()
  })
  it('leaves a private page once the member has logged out elsewhere', async () => {
    const { at } = open('/settings', released({ me: a }))
    await screen.findByRole('heading', { name: 'Settings' })
    await announce(guest)
    expect(await screen.findByRole('link', { name: 'Join' })).toBeInTheDocument()
    expect(at()).toBe('/login?next=%2Fsettings')
  })
  it('stops listening once the app is gone', async () => {
    const { unmount } = open('/creators', guest)
    await screen.findByRole('link', { name: 'Join' })
    unmount()
    const reads = server.sent('GET state').length
    await announce(released({ me: b }))
    expect(server.sent('GET state')).toHaveLength(reads)
  })
  it('still checks on return when the browser cannot pass messages between tabs', async () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    vi.restoreAllMocks()
    open('/creators', guest)
    await screen.findByRole('link', { name: 'Join' })
    await returnTo(released({ me: b }))
    expect(await screen.findByRole('button', { name: 'Account' })).toBeInTheDocument()
  })
})

it('keeps a fresh recovery code on screen when the reset signs this browser out', async () => {
  const { user } = open('/creator/recover', { me: a })
  server.on('POST auth/recover', () => {
    server.state = snapshot()
    return { code }
  })
  await user.type(await screen.findByLabelText('Email'), 'mira@example.test')
  await user.type(screen.getByLabelText('Recovery code'), code)
  await user.type(screen.getByLabelText('New password'), 'another long one')
  await user.click(screen.getByRole('button', { name: 'Set new password' }))
  expect(await screen.findByRole('link', { name: 'Join' })).toBeInTheDocument()
  expect(screen.getByRole('group', { name: 'Recovery code' })).toHaveTextContent(code)
})
