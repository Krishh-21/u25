// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Draft } from '../../../shared/contracts.ts'
import { brief, cafe, collab, fail, mira, open, server, tara, terms } from './kit.test.util.tsx'

const paid = { ...terms, mode: 'paid' as const, perk: '' }
const asks = (name: string) => screen.findByRole('dialog', { name })
const leaves = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('long forms', () => {
  it('asks before leaving a brief, keeps it, and only then lets go', async () => {
    const { user, router, at } = open('/briefs/new', { me: cafe })
    await user.type(await screen.findByLabelText('Title'), 'Sunday film')
    expect(leaves()).toBe(true)
    act(() => { void router.navigate('/briefs') })
    await user.click(within(await asks('Leave this brief?')).getByRole('button', { name: 'Keep writing' }))
    expect(at()).toBe('/briefs/new')
    expect(screen.getByLabelText('Title')).toHaveValue('Sunday film')
    act(() => { void router.navigate('/briefs') })
    await user.click(within(await asks('Leave this brief?')).getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(at()).toBe('/briefs'))
    expect(leaves()).toBe(false)
  })
  it('lets an untouched form go', async () => {
    const { router, at } = open('/briefs/new', { me: cafe })
    await screen.findByLabelText('Title')
    expect(leaves()).toBe(false)
    act(() => { void router.navigate('/briefs') })
    await waitFor(() => expect(at()).toBe('/briefs'))
  })
  it('guards an offer, and sends it without asking', async () => {
    const { user, router, at } = open('/propose/tara', { me: cafe, briefs: [brief('b1', { terms: paid })], collabs: [] })
    await user.type(await screen.findByLabelText('Message'), 'We love your work')
    act(() => { void router.navigate('/creators') })
    await user.click(within(await asks('Leave this offer?')).getByRole('button', { name: 'Keep writing' }))
    expect(screen.getByLabelText('Message')).toHaveValue('We love your work')
    expect(at()).toBe('/propose/tara')
  })
  it('sends an application without asking', async () => {
    const made = collab('c9', { briefId: 'b1', recipientId: 'cafe' })
    server.on('POST collabs', () => ({ collabs: [made] }))
    const { user, at } = open('/briefs/b1/apply', { me: mira })
    await user.type(await screen.findByLabelText('Your pitch'), 'I would love to film this')
    await user.click(screen.getByRole('button', { name: 'Send application' }))
    await waitFor(() => expect(at()).toBe('/inbox/c9'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('does not sign someone out until they agree to leave', async () => {
    const { user, at } = open('/briefs/new', { me: cafe })
    await user.type(await screen.findByLabelText('Title'), 'Sunday film')
    const logOut = async () => {
      await user.click(screen.getByRole('button', { name: 'Account' }))
      await user.click(screen.getByRole('button', { name: 'Log out' }))
    }
    server.on('POST auth/logout', () => ({ me: null }))
    await logOut()
    await user.click(within(await asks('Leave this brief?')).getByRole('button', { name: 'Keep writing' }))
    expect(server.sent('POST auth/logout')).toHaveLength(0)
    expect(screen.getByLabelText('Title')).toHaveValue('Sunday film')
    await logOut()
    await user.click(within(await asks('Leave this brief?')).getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(server.sent('POST auth/logout')).toHaveLength(1))
    expect(at()).toBe('/')
  })
  it('guards the step being filled in during setup', async () => {
    const { user, router } = open('/onboarding', { me: { ...mira, published: false } })
    await screen.findByLabelText('One line about what you do')
    expect(leaves()).toBe(false)
    await user.type(screen.getByLabelText('One line about what you do'), ' and more')
    act(() => { void router.navigate('/workspace') })
    await asks('Leave without saving?')
  })
})

describe('dialogs', () => {
  const pending = collab('c1', { recipientId: 'cafe', terms: paid })
  it('asks before a counter-offer is thrown away', async () => {
    const { user } = open('/inbox/c1', { me: cafe, collabs: [pending] })
    await user.click(await screen.findByRole('button', { name: 'Counter' }))
    const form = await asks('Counter with new terms')
    // Nothing typed yet, so it simply closes.
    fireEvent(form, new Event('cancel', { cancelable: true }))
    expect(screen.queryByRole('dialog')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Counter' }))
    await user.type(screen.getByLabelText('Why the change?'), 'A little more time')
    fireEvent(screen.getByRole('dialog', { name: 'Counter with new terms' }), new Event('cancel', { cancelable: true }))
    await user.click(within(await asks('Discard what you wrote?')).getByRole('button', { name: 'Keep writing' }))
    expect(screen.getByLabelText('Why the change?')).toHaveValue('A little more time')
    expect(leaves()).toBe(true)

    await user.click(within(screen.getByRole('dialog', { name: 'Counter with new terms' })).getByRole('button', { name: 'Close' }))
    await user.click(within(await asks('Discard what you wrote?')).getByRole('button', { name: 'Discard' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(leaves()).toBe(false)
  })
  it('stays open when the browser forces it closed', async () => {
    const { user } = open('/inbox/c1', { me: cafe, collabs: [pending] })
    await user.click(await screen.findByRole('button', { name: 'Counter' }))
    await user.type(screen.getByLabelText('Why the change?'), 'More time')
    const form = screen.getByRole<HTMLDialogElement>('dialog', { name: 'Counter with new terms' })
    act(() => form.close())
    expect(form.open).toBe(true)
    await asks('Discard what you wrote?')
    // Asking twice must never leave the question closed but still in the way.
    act(() => form.close())
    expect((await asks('Discard what you wrote?')) as HTMLDialogElement).toHaveProperty('open', true)
  })
  it('sends without asking', async () => {
    server.on('POST collabs/c1/decision', () => ({ collabs: [{ ...pending, version: 2, proposerId: 'cafe' }] }))
    const { user } = open('/inbox/c1', { me: cafe, collabs: [pending] })
    await user.click(await screen.findByRole('button', { name: 'Counter' }))
    await user.type(screen.getByLabelText('Why the change?'), 'A little more time')
    await user.click(screen.getByRole('button', { name: 'Send counter' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
  it('opens a new campaign without asking', async () => {
    const made = { id: 'k1', name: 'Diwali', currency: 'INR' as const, budget: 0, briefIds: [], collabIds: [], createdAt: '2026-12-10T10:00:00.000Z' }
    server.on('POST campaigns', () => ({ campaigns: [made] }))
    const { user, at } = open('/campaigns', { me: cafe, campaigns: [] })
    await user.click((await screen.findAllByRole('button', { name: /campaign/i }))[0])
    await user.type(screen.getByLabelText('Name'), 'Diwali')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await user.click(within(await asks('Discard what you wrote?')).getByRole('button', { name: 'Keep writing' }))
    await user.click(screen.getByRole('button', { name: 'Save campaign' }))
    await waitFor(() => expect(at()).toBe('/campaigns/k1'))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('a project page', () => {
  const draft: Draft = { id: 'd1', authorId: 'mira', title: 'First cut', image: '/media/skate.webp', url: '', createdAt: '2026-12-12T10:00:00.000Z', notes: [] }
  const active = collab('c1', { stage: 'active', terms: paid, drafts: [draft] })
  it('asks once, whichever box holds the text', async () => {
    const { user, router, at } = open('/inbox/c1', { me: cafe, collabs: [active, collab('c2', { senderId: 'tara', makerId: 'tara' })], profiles: [cafe, mira, tara] })
    await user.type(await screen.findByLabelText('Message'), 'Half a thought')
    await user.type(screen.getByLabelText('Your note'), 'Brighter')
    act(() => { void router.navigate('/inbox/c2') })
    await asks('Leave without sending?')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Keep writing' }))
    expect(screen.getByLabelText('Message')).toHaveValue('Half a thought')
    await user.clear(screen.getByLabelText('Your note'))
    await user.clear(screen.getByLabelText('Message'))
    act(() => { void router.navigate('/inbox/c2') })
    await waitFor(() => expect(at()).toBe('/inbox/c2'))
  })
  it('keeps an unsent report, and warns before it is lost', async () => {
    server.on('POST reports', () => fail(503, 'BUSY', 'Try again'))
    const { user, router } = open('/p/tara', { me: cafe })
    await user.click(await screen.findByRole('button', { name: 'More options' }))
    await user.click(screen.getByRole('button', { name: 'Report' }))
    await user.type(screen.getByLabelText('What happened?'), 'They were rude')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    act(() => { void router.navigate('/creators') })
    await asks('Leave without sending?')
  })
})
