// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Boundary } from '../App.tsx'
import type { Decision, ProfileFields } from '../../../shared/contracts.ts'
import { brief, cafe, collab, fail, gift, kabir, mira, open, server, snapshot, tara, terms } from './kit.test.util.tsx'

describe('publishing from the editor', () => {
  it('says what is missing, then publishes', async () => {
    const { user } = open('/workspace/profile', { me: { ...tara, published: false, headline: '' } })
    server.on<Partial<ProfileFields>>('PATCH me', body => snapshot({ me: { ...tara, ...body } }))
    await user.click(await screen.findByRole('button', { name: 'Publish profile' }))
    expect(await screen.findByText('To be listed, add a one-line introduction.')).toBeInTheDocument()
    expect(server.sent('PATCH me')).toEqual([])
    await user.type(screen.getByLabelText('Headline'), 'Stylist')
    await user.click(screen.getByRole('button', { name: 'Publish profile' }))
    expect(await screen.findByRole('button', { name: 'Hide profile' })).toBeInTheDocument()
    expect(server.sent('PATCH me')[0]).toMatchObject({ published: true, headline: 'Stylist' })
  })
  it('refuses a bad link or fee and points at the field', async () => {
    const { user } = open('/workspace/profile', { me: { ...tara, published: false } })
    await user.type(await screen.findByLabelText('Web link 2'), 'http://insecure.test')
    await user.clear(screen.getByLabelText('Starting fee (optional)'))
    await user.type(screen.getByLabelText('Starting fee (optional)'), '12.345')
    await user.click(screen.getByRole('button', { name: 'Publish profile' }))
    expect(await screen.findByText('Fix the marked fields first.')).toBeInTheDocument()
    expect(screen.getByLabelText('Web link 2')).toHaveAccessibleDescription(/https/)
    expect(screen.getByLabelText('Starting fee (optional)')).toHaveAccessibleDescription(/valid amount/)
  })
  it('asks before losing edits', async () => {
    const { user, at } = open('/workspace/profile', { me: tara })
    await user.type(await screen.findByLabelText('About'), ' more')
    await user.click(screen.getByRole('link', { name: 'View profile' }))
    await user.click(await screen.findByRole('button', { name: 'Keep editing' }))
    expect(at()).toBe('/workspace/profile')
    expect(screen.getByLabelText('About')).toHaveValue('Tara Rao bio more')
    await user.click(screen.getByRole('link', { name: 'View profile' }))
    await user.click(await screen.findByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(at()).toBe('/p/tara'))
  })
  it('adds custom chips without duplicates', async () => {
    const { user } = open('/workspace/profile', { me: tara })
    const add = await screen.findByLabelText('Add another craft')
    await user.type(add, 'Puppetry{Enter}')
    await user.type(add, 'film')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByRole('checkbox', { name: 'Puppetry' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Film' })).toBeChecked()
    await user.click(screen.getByRole('checkbox', { name: 'Puppetry' }))
    expect(screen.queryByRole('checkbox', { name: 'Puppetry' })).toBeNull()
  })
})

describe('changes from the other side', () => {
  it('keeps a counter draft when the terms move underneath it', async () => {
    const { user } = open('/inbox/c1', { me: cafe, collabs: [collab('c1')] })
    server.on('POST collabs/c1/events', () => {
      server.state = { ...server.state, collabs: [collab('c1', { version: 2, terms: { ...terms, fee: 7000 } })] }
      return fail(409, 'STALE', 'This changed. Reload first.')
    })
    await user.click(await screen.findByRole('button', { name: 'Counter' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Why the change?'), 'My reason')
    await user.click(within(dialog).getByRole('button', { name: 'Send counter' }))
    expect(await within(dialog).findByText(/now ₹7,000 \+ perks/)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Why the change?')).toHaveValue('My reason')
    server.on('POST collabs/c1/events', () => ({}))
    await user.click(within(dialog).getByRole('button', { name: 'Send counter' }))
    await waitFor(() => expect(server.sent<Decision>('POST collabs/c1/events').at(-1)?.version).toBe(2))
  })
  it('never accepts terms that were replaced while reading', async () => {
    const { user } = open('/inbox/c1', { me: cafe, collabs: [collab('c1', { version: 4 })] })
    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    server.state = { ...server.state, collabs: [collab('c1', { version: 5, terms: { ...terms, fee: 1 } })] }
    server.on('POST collabs/c1/events', () => fail(409, 'STALE', 'Newer terms arrived.'))
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(screen.getAllByText('₹1').length).toBeGreaterThan(0))
    expect(within(screen.getByRole('dialog')).getByText('₹8,000')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Accept these terms' }))
    expect(await screen.findByText('Newer terms arrived.')).toBeInTheDocument()
    expect(server.sent<Decision>('POST collabs/c1/events')).toEqual([{ action: 'accept', version: 4 }])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('says when the connection drops and recovers', async () => {
    const { user } = open('/workspace', { me: mira })
    await screen.findByRole('heading', { name: 'Hey, Mira' })
    server.on('GET state', () => fail(503, 'DOWN', 'Offline for a moment.'))
    fireEvent(window, new Event('focus'))
    expect(await screen.findByText(/Offline for a moment/)).toBeInTheDocument()
    server.handlers.clear()
    await user.click(screen.getByRole('button', { name: 'Reconnect' }))
    await waitFor(() => expect(screen.queryByText(/Offline for a moment/)).toBeNull())
  })
  it('sends an expired session to login with the way back', async () => {
    const { user, at } = open('/settings', { me: mira })
    server.on('PATCH me', () => {
      server.state = snapshot()
      return fail(401, 'LOGIN', 'Log in again.')
    })
    await user.click(await screen.findByRole('checkbox', { name: /Taking direct requests/ }))
    await waitFor(() => expect(at()).toBe('/login?next=%2Fsettings'))
  })
})

describe('shared sample accounts', () => {
  it('warns next to send, and at entry', async () => {
    const offer = open('/propose/tara', { me: { ...mira, demo: false } })
    expect(await screen.findByText(/Tara is a shared sample account\. Anyone using it can read this conversation/)).toBeInTheDocument()
    offer.unmount()
    const real = open('/propose/tara', { me: { ...mira, demo: false }, profiles: [{ ...tara, demo: false }] })
    await screen.findByRole('button', { name: 'Send offer' })
    expect(screen.queryByText(/shared sample account/)).toBeNull()
    real.unmount()
    const entry = open('/brand/signup')
    expect(await screen.findByText(/local test copy.*practice details only/i)).toBeInTheDocument()
    entry.unmount()
    const together = open('/brand/signup', { social: { practice: false, instagram: false, youtube: true } })
    expect(await screen.findByText(/Create your own account to connect a real channel/)).toBeInTheDocument()
    expect(screen.queryByText(/practice details only/i)).toBeNull()
    together.unmount()
    open('/brand/signup', { demoEnabled: false })
    await screen.findByLabelText('Brand name')
    expect(screen.queryByText(/local test copy/i)).toBeNull()
  })
})

describe('dead ends always lead somewhere', () => {
  it.each([
    ['/propose/mira', 'That’s you'], ['/propose/nobody', /private or no longer here/], ['/briefs/b1/apply', /already applied/],
    ['/briefs/none/apply', /can’t find that brief/], ['/briefs/own/apply', /your own brief/], ['/briefs/shut/apply', /Applications are closed/],
  ])('%s', async (path, title) => {
    open(path, { me: mira, collabs: [collab('c1', { briefId: 'b1' })], briefs: [brief('b1'), brief('own', { ownerId: 'mira' }), brief('shut', { open: false })] })
    const heading = await screen.findByRole('heading', { level: 1, name: title })
    expect(heading.parentElement!.querySelector('a')).toBeInTheDocument()
  })
  it('stops brand to brand offers, brand applications and blocked people', async () => {
    const brand = { ...cafe, id: 'z', handle: 'z', name: 'Zed' }
    const a = open('/propose/cafe', { me: brand })
    expect(await screen.findByRole('heading', { name: /Brands can only/ })).toBeInTheDocument()
    a.unmount()
    const b = open('/briefs/b1/apply', { me: brand })
    expect(await screen.findByRole('heading', { name: /Only creators can apply/ })).toBeInTheDocument()
    b.unmount()
    open('/propose/tara', { me: mira, blocked: ['tara'] })
    expect(await screen.findByRole('heading', { name: 'You blocked Tara Rao' })).toBeInTheDocument()
  })
  it('greets an empty network', async () => {
    const people = open('/brands', { profiles: [] })
    expect(await screen.findByRole('heading', { name: 'No brands have published yet' })).toBeInTheDocument()
    people.unmount()
    const calls = open('/briefs', { briefs: [] })
    expect(await screen.findByRole('heading', { name: /No open briefs/ })).toBeInTheDocument()
    calls.unmount()
    open('/how-it-works')
    expect(await screen.findByText(/doesn’t hold, move or guarantee money/)).toBeInTheDocument()
  })
  it('catches a broken page', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken = () => { throw new Error('boom') }
    render(<Boundary><Broken /></Boundary>)
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument()
    quiet.mockRestore()
  })
})

describe('a brand’s other views', () => {
  it('covers each side of a finished gift and a cancellation', async () => {
    const done = open('/inbox/c1', { me: cafe, collabs: [collab('c1', {
      stage: 'completed', terms: gift, perkReceived: true,
      history: [
        { action: 'propose', actorId: 'mira', at: '2026-12-10T10:00:00Z', text: 'Hi', terms: gift },
        { action: 'accept', actorId: 'cafe', at: '2026-12-11T10:00:00Z' },
        { action: 'review', actorId: 'mira', at: '2026-12-12T10:00:00Z', stars: 4, text: 'Lovely' },
      ],
    })] })
    expect(await screen.findByText('Gift confirmed as received')).toBeInTheDocument()
    expect(screen.getByText(/^Agreed 11 Dec 2026/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '4 out of 5' })).toBeInTheDocument()
    done.unmount()
    open('/inbox/c1', { me: cafe, collabs: [collab('c1', { stage: 'active', cancelBy: 'cafe' })] })
    expect(await screen.findByText('Work is paused until they answer.')).toBeInTheDocument()
  })
  it('opens the menus by keyboard and closes with Escape', async () => {
    const { user } = open('/creators', { me: kabir })
    await user.click(await screen.findByRole('button', { name: 'Account' }))
    expect(screen.getByRole('link', { name: 'View profile' })).toHaveAttribute('href', '/p/kabir')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('link', { name: 'View profile' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Account' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = await screen.findByRole('dialog', { name: 'Menu' })
    await user.click(within(menu).getByRole('link', { name: 'Casting calls' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

it('names messages with its visible unread count', async () => {
  open('/workspace', { me: mira, collabs: [collab('c1', { unread: true }), collab('c2')] })
  const links = await screen.findAllByRole('link', { name: 'Messages 1 unread' })
  expect(links).toHaveLength(2)
  for (const link of links) expect(link).not.toHaveAttribute('aria-label')
})

it('focuses a clicked button where the browser would not, so dialogs can hand focus back', async () => {
  open('/', { me: mira })
  // A bare click leaves focus alone, exactly as WebKit does.
  const account = await screen.findByRole('button', { name: 'Account' })
  fireEvent.click(account)
  expect(account).toHaveFocus()
})

describe('menus in WebKit, where pressing a button or link focuses the page instead', () => {
  /** Mirrors the traced order: press, focus lands on main unless the press was handled, then a click if the target is still there. */
  const press = (target: HTMLElement) => {
    fireEvent.pointerDown(target)
    if (fireEvent.mouseDown(target)) document.getElementById('main')!.focus()
    if (target.isConnected) fireEvent.click(target)
  }
  const thread = () => open('/inbox/c1', { me: mira, collabs: [collab('c1', { stage: 'active' })] })
  it('opens the report from a thread and leaves focus on the menu button', async () => {
    thread()
    const more = await screen.findByRole('button', { name: 'More options' })
    press(more)
    const focus = vi.spyOn(more, 'focus')
    press(screen.getByRole('button', { name: 'Report' }))
    expect(await screen.findByRole('dialog', { name: /Report Loop Cafe/ })).toBeInTheDocument()
    expect(focus).toHaveBeenCalled()
  })
  it('follows a link and toggles shut', async () => {
    const { at } = thread()
    const account = await screen.findByRole('button', { name: 'Account' })
    press(account)
    press(account)
    expect(screen.queryByRole('link', { name: 'Edit profile' })).toBeNull()
    press(account)
    press(screen.getByRole('link', { name: 'Edit profile' }))
    await waitFor(() => expect(at()).toBe('/workspace/profile'))
  })
  it('still closes on a press outside or on tabbing past the end', async () => {
    const { user } = thread()
    const more = await screen.findByRole('button', { name: 'More options' })
    press(more)
    press(screen.getByRole('heading', { level: 1 }))
    expect(screen.queryByRole('button', { name: 'Report' })).toBeNull()
    more.focus()
    await user.keyboard('{Enter}')
    await user.tab()
    expect(screen.getByRole('button', { name: 'Report' })).toHaveFocus()
    await user.tab()
    await user.tab()
    expect(screen.queryByRole('button', { name: 'Report' })).toBeNull()
  })
})

it('moves focus with the page, so it never pulls someone out of a field they have started', async () => {
  const { user } = open('/creator/login')
  await user.click(await screen.findByRole('link', { name: 'Forgot password?' }))
  // The heading and the focus move arrive in the same commit.
  const heading = await screen.findByRole('heading', { name: 'Reset your creator password' })
  expect(heading.closest('main')).toHaveFocus()
  screen.getByLabelText('Email').focus()
  await user.keyboard('a@example.test')
  expect(screen.getByLabelText('Email')).toHaveValue('a@example.test')
})
