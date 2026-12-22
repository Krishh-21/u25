// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AccountExport, Collab } from '../../../shared/contracts.ts'
import { cafe, collab, fail, mira, open, server } from './kit.test.util.tsx'

const code = '0123-4567-89AB-CDEF-0123-4567-89AB-CDEF'
const fresh = 'FEDC-BA98-7654-3210-FEDC-BA98-7654-3210'
const member = { ...mira, demo: false }
const stored = () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state])

describe('sample identities at login', () => {
  it('offers the original samples even when one has hidden their profile', async () => {
    open('/creator/login', { profiles: [], demoOptions: [mira, cafe] })
    expect(await screen.findByRole('button', { name: /Mira Rao/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Loop Cafe/ })).toBeNull()
  })
  it('never offers them when samples are off', async () => {
    open('/creator/login', { demoEnabled: false, demoOptions: [mira] })
    await screen.findByLabelText('Email')
    expect(screen.queryByRole('button', { name: /Mira Rao/ })).toBeNull()
  })
})

describe('forgotten password', () => {
  for (const role of ['creator', 'brand'] as const) {
    it(`is reachable from the ${role} login and leads back`, async () => {
      const { user, at } = open(`/${role}/login?next=/p/tara`)
      await user.click(await screen.findByRole('link', { name: 'Forgot password?' }))
      expect(at()).toBe(`/${role}/recover?next=%2Fp%2Ftara`)
      expect(await screen.findByText(/doesn’t send reset emails/)).toBeInTheDocument()
      await user.click(screen.getByRole('link', { name: 'Back to login' }))
      expect(at()).toBe(`/${role}/login?next=%2Fp%2Ftara`)
    })
  }

  it('swaps a saved code for a new password, shows the next code once, then asks for a normal login', async () => {
    const { user, at } = open('/brand/recover?next=/p/tara')
    server.on('POST auth/recover', () => ({ code: fresh }))
    await user.type(await screen.findByLabelText('Email'), ' cafe@example.test ')
    await user.type(screen.getByLabelText('Recovery code'), code.toLowerCase().replaceAll('-', ' '))
    await user.type(screen.getByLabelText('New password'), 'another long one')
    await user.click(screen.getByRole('button', { name: 'Set new password' }))

    const shown = await screen.findByRole('group', { name: 'Recovery code' })
    expect(shown).toHaveTextContent(fresh)
    expect(shown).toHaveFocus()
    expect(server.sent('POST auth/recover')).toEqual([{ role: 'brand', email: 'cafe@example.test', code, password: 'another long one' }])
    expect(screen.queryByLabelText('New password')).toBeNull()
    expect(at()).toBe('/brand/recover?next=%2Fp%2Ftara'.replaceAll('%2F', '/'))
    expect(stored()).not.toContain(fresh)

    await user.click(screen.getByRole('button', { name: 'Copy code' }))
    expect(await screen.findByText('Copied')).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe(fresh)

    await user.click(screen.getByRole('button', { name: 'I’ve saved it, log in' }))
    await waitFor(() => expect(at()).toBe('/brand/login?next=%2Fp%2Ftara'))
    expect(await screen.findByLabelText('Password')).toHaveValue('')
    expect(document.body).not.toHaveTextContent(fresh)
  })

  it('explains each field, and keeps what was typed when the code is refused', async () => {
    const { user } = open('/creator/recover')
    server.on('POST auth/recover', () => fail(401, 'BAD_RECOVERY', 'Those details do not match.'))
    await user.type(await screen.findByLabelText('Recovery code'), '1234-XYZ')
    await user.click(screen.getByRole('button', { name: 'Set new password' }))
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(/valid email/)
    expect(screen.getByLabelText('Recovery code')).toHaveAccessibleDescription(/eight groups of four/)
    expect(screen.getByLabelText('New password')).toHaveAccessibleDescription(/at least 10/)
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveFocus())
    expect(server.sent('POST auth/recover')).toEqual([])

    await user.type(screen.getByLabelText('Email'), 'a@example.test')
    await user.clear(screen.getByLabelText('Recovery code'))
    await user.type(screen.getByLabelText('Recovery code'), code)
    await user.type(screen.getByLabelText('New password'), 'another long one')
    await user.click(screen.getByRole('button', { name: 'Set new password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Those details do not match.')
    expect(screen.getByLabelText('Recovery code')).toHaveValue(code)
  })

  it('checks before you leave with an unsaved code', async () => {
    const { user, router, at } = open('/creator/recover')
    server.on('POST auth/recover', () => ({ code: fresh }))
    await user.type(await screen.findByLabelText('Email'), 'a@example.test')
    await user.type(screen.getByLabelText('Recovery code'), code)
    await user.type(screen.getByLabelText('New password'), 'another long one')
    await user.click(screen.getByRole('button', { name: 'Set new password' }))
    await screen.findByRole('group', { name: 'Recovery code' })
    void router.navigate('/creators')
    const guard = await screen.findByRole('dialog', { name: 'Leave without your code?' })
    await user.click(within(guard).getByRole('button', { name: 'Stay here' }))
    expect(at()).toBe('/creator/recover')
    expect(screen.getByRole('group', { name: 'Recovery code' })).toHaveTextContent(fresh)
  })
})

describe('recovery code in settings', () => {
  it('creates a code with the current password and only closes on purpose', async () => {
    const { user } = open('/settings', { me: member, recoveryReady: false })
    let correct = false
    server.on('POST auth/recovery-code', () => {
      if (!correct) return fail(400, 'WRONG', 'That is not your current password.')
      server.state = { ...server.state, recoveryReady: true }
      return { code }
    })
    await user.click(await screen.findByRole('button', { name: 'Create recovery code' }))
    let dialog = screen.getByRole('dialog', { name: 'Create a recovery code' })
    await user.click(within(dialog).getByRole('button', { name: 'Create code' }))
    expect(within(dialog).getByLabelText('Your current password')).toHaveAccessibleDescription(/Add your current password/)
    await user.type(within(dialog).getByLabelText('Your current password'), 'old password')
    await user.click(within(dialog).getByRole('button', { name: 'Create code' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That is not your current password.')
    correct = true
    await user.click(within(dialog).getByRole('button', { name: 'Create code' }))

    dialog = await screen.findByRole('dialog', { name: 'Save this code now' })
    expect(within(dialog).getByRole('group', { name: 'Recovery code' })).toHaveTextContent(code)
    expect(stored()).not.toContain(code)
    // Escape, the backdrop and a browser-forced close all leave the only copy on screen.
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    fireEvent.pointerDown(dialog)
    ;(dialog as HTMLDialogElement).close()
    expect(within(dialog).queryByRole('button', { name: 'Close' })).toBeNull()
    expect(dialog).toHaveAttribute('open')
    expect(dialog).toHaveTextContent(code)

    await user.click(within(dialog).getByRole('button', { name: 'I’ve saved it' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body).not.toHaveTextContent(code)
    expect(await screen.findByRole('button', { name: 'Replace recovery code' })).toBeInTheDocument()
    expect(server.sent('POST auth/recovery-code').at(-1)).toEqual({ current: 'old password' })
  })
  it('warns that replacing cancels the old code', async () => {
    const { user } = open('/settings', { me: member, recoveryReady: true })
    expect(await screen.findByText(/Changing your password cancels it/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Replace recovery code' }))
    expect(screen.getByRole('dialog', { name: 'Replace your recovery code' })).toHaveTextContent(/old code stops working/)
  })
  it('says how to copy by hand when the clipboard is blocked', async () => {
    const { user } = open('/settings', { me: member })
    server.on('POST auth/recovery-code', () => ({ code }))
    await user.click(await screen.findByRole('button', { name: 'Create recovery code' }))
    await user.type(screen.getByLabelText('Your current password'), 'old password')
    await user.click(screen.getByRole('button', { name: 'Create code' }))
    const copy = await screen.findByRole('button', { name: 'Copy code' })
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'))
    await user.click(copy)
    expect(await screen.findByText(/Select the code and copy it yourself/)).toBeInTheDocument()
  })
  it('is not offered to sample accounts', async () => {
    open('/settings', { me: mira })
    await screen.findByText(/Sample accounts share/)
    expect(screen.queryByRole('button', { name: /recovery code/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Download your data' })).toBeNull()
  })
})

describe('account download', () => {
  afterEach(() => { vi.restoreAllMocks() })
  it('saves a JSON file after a password check', async () => {
    const record: AccountExport = {
      format: 'featfolk-account-v1', exportedAt: '2026-12-22T00:00:00.000Z', email: 'mira@example.test', profile: member,
      briefs: [], collabs: [], saved: ['tara'], blocked: [], reports: [],
    }
    let file: Blob | undefined
    const links: HTMLAnchorElement[] = []
    URL.createObjectURL = vi.fn((blob: Blob) => { file = blob; return 'blob:record' }) as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const make = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: ElementCreationOptions) => {
      const made = make(tag, options)
      if (made instanceof HTMLAnchorElement) links.push(made)
      return made
    })
    const { user } = open('/settings', { me: member })
    server.on('POST me/export', () => fail(400, 'WRONG', 'That is not your current password.'))
    await user.click(await screen.findByRole('button', { name: 'Download your data' }))
    const dialog = screen.getByRole('dialog', { name: 'Download your data' })
    expect(dialog).toHaveTextContent(/conversations/)
    await user.type(within(dialog).getByLabelText('Your current password'), 'old password')
    await user.click(within(dialog).getByRole('button', { name: 'Download file' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That is not your current password.')
    expect(click).not.toHaveBeenCalled()
    server.on('POST me/export', () => record)
    await user.click(within(dialog).getByRole('button', { name: 'Download file' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(click).toHaveBeenCalledOnce()
    expect(links.find(a => a.download)?.download).toMatch(/^featfolk-account-\d{4}-\d\d-\d\d\.json$/)
    expect(file?.type).toBe('application/json')
    expect(JSON.parse(await file!.text())).toEqual(record)
    expect(server.sent('POST me/export').at(-1)).toEqual({ current: 'old password' })
  })
})

describe('deadline in a calendar', () => {
  const show = (change: Partial<Collab>) => {
    const c = collab('c1', change)
    return open(`/inbox/${c.id}`, { me: mira, collabs: [c] })
  }
  for (const stage of ['active', 'submitted'] as const) {
    it(`is offered while a project is ${stage}`, async () => {
      show({ stage })
      const link = await screen.findByRole('link', { name: 'Add due date to calendar' })
      expect(link).toHaveAttribute('href', expect.stringMatching(/^\/api\/v1\/collabs\/.+\/deadline\.ics$/))
      expect(link).toHaveAttribute('download')
      expect(screen.getByText(/won’t change if the project does/)).toBeInTheDocument()
    })
  }
  it('is not offered before acceptance, after the end or once blocked', async () => {
    for (const change of [{ stage: 'pending' }, { stage: 'completed' }, { stage: 'active', blocked: true }] as Partial<Collab>[]) {
      const view = show(change)
      await screen.findByRole('region', { name: 'Where things stand' })
      expect(screen.queryByRole('link', { name: 'Add due date to calendar' })).toBeNull()
      view.unmount()
    }
  })
})
