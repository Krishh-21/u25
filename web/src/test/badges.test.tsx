// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Snapshot, SocialBadge, SocialConnection, SocialOptions } from '../../../shared/contracts.ts'
import { fail, kabir, mira, open, released, server, site, tara } from './kit.test.util.tsx'

const start = new Date('2026-12-22T06:00:00.000Z')
const minutes = 60_000
const day = 24 * 60 * minutes
const at = (ms: number) => new Date(start.getTime() + ms).toISOString()
const real: SocialOptions = { practice: false, instagram: true, youtube: true, dm: { handle: '@operator_inbox', url: 'https://ig.me/m/operator_inbox' } }
const badge = (over: Partial<SocialBadge> = {}): SocialBadge => ({
  provider: 'instagram', label: '@tara', url: 'https://www.instagram.com/tara/', audience: 9100, checkedAt: at(-2 * day), expiresAt: at(26 * day), practice: false, ...over,
})
const channel = badge({ provider: 'youtube', label: 'Tara Films', url: 'https://www.youtube.com/channel/UC1' })
const showing = (...socials: SocialBadge[]): Partial<Snapshot> => ({ profiles: [{ ...tara, socials }, kabir], social: real, site, demoEnabled: false })
const list = () => screen.queryByRole('list', { name: 'Linked social accounts' })
const reads = () => server.sent('GET state').length
/** Lets time pass, and everything that waited for it. */
const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms))
const GUEST_MS = 8000

function hold() {
  const waiting: ((reply: Partial<Snapshot> | ReturnType<typeof fail>) => void)[] = []
  server.on('GET state', () => new Promise(resolve => { waiting.push(resolve) }))
  return waiting
}
async function visit(path: string, state: Partial<Snapshot>) {
  const view = open(path, state)
  await pass()
  return view
}
const go = async (view: Awaited<ReturnType<typeof visit>>, to: string | number) => {
  await act(async () => { await view.router.navigate(to as string) })
}
const visibility = (state: DocumentVisibilityState) => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)

// Before the real timers come back, or a restored spy would leave a fake one behind.
afterEach(() => { vi.restoreAllMocks() })
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: start })
})

describe('a guest with a profile open', () => {
  it('sees a hidden badge go by itself, without losing their place', async () => {
    await visit('/p/tara', showing(badge(), channel))
    expect(within(list()!).getByText('@tara')).toBeInTheDocument()
    expect(reads()).toBe(1)
    const kept = within(list()!).getByText('Tara Films').closest('details')!
    kept.open = true
    const copy = screen.getByRole('button', { name: 'Copy link' })
    copy.focus()
    const scroll = vi.spyOn(window, 'scrollTo')
    server.state = { ...server.state, ...showing(channel) }
    await pass(GUEST_MS)
    expect(screen.queryByText('@tara')).toBeNull()
    expect(within(list()!).getByText('Tara Films').closest('details')).toBe(kept)
    expect(kept.open).toBe(true)
    expect(copy).toHaveFocus()
    expect(scroll).not.toHaveBeenCalled()
    server.state = { ...server.state, ...showing() }
    await pass(GUEST_MS)
    expect(list()).toBeNull()
    expect(reads()).toBe(3)
  })
  it('asks at a steady pace and only there', async () => {
    const view = await visit('/creators', showing(badge()))
    await pass(60_000)
    expect(reads()).toBe(1)
    await go(view, '/p/tara')
    await pass()
    expect(reads()).toBe(2)
    await pass(3 * GUEST_MS)
    expect(reads()).toBe(5)
    await go(view, '/p/tara/work/1')
    await pass()
    expect(reads()).toBe(5)
    await go(view, '/creators')
    await pass(60_000)
    expect(reads()).toBe(5)
  })
  it('rests in a hidden tab, and asks at once on return', async () => {
    await visit('/p/tara', showing(badge()))
    visibility('hidden')
    await pass(60_000)
    expect(reads()).toBe(1)
    server.state = { ...server.state, ...showing() }
    visibility('visible')
    fireEvent(document, new Event('visibilitychange'))
    await pass()
    expect(reads()).toBe(2)
    expect(list()).toBeNull()
  })
  it('never piles up reads behind a slow one, but doesn’t wait for a lost one forever', async () => {
    await visit('/p/tara', showing(badge()))
    const waiting = hold()
    await pass(3 * GUEST_MS)
    expect(waiting).toHaveLength(1)
    await pass(3 * GUEST_MS)
    expect(waiting).toHaveLength(2)
    await act(async () => { waiting[1](showing()) })
    await pass()
    expect(list()).toBeNull()
    // The lost one turns up after all, with what was true back then.
    await act(async () => { waiting[0](showing(badge())) })
    await pass()
    expect(list()).toBeNull()
  })
  it('keeps the page through an outage, then catches up', async () => {
    await visit('/p/tara', showing(badge()))
    server.on('GET state', () => fail(503, 'X', 'Not now.'))
    await pass(2 * GUEST_MS)
    expect(list()).toBeInTheDocument()
    expect(screen.queryByText('Not now.')).toBeNull()
    server.handlers.clear()
    server.state = { ...server.state, ...showing() }
    await pass(GUEST_MS)
    expect(list()).toBeNull()
  })
  it('leaves members to their own regular refresh', async () => {
    await visit('/p/tara', { ...showing(badge()), me: { ...mira, demo: false } })
    expect(list()).toBeInTheDocument()
    await pass(2 * GUEST_MS)
    expect(reads()).toBe(1)
    await pass(GUEST_MS)
    expect(reads()).toBe(2)
  })
})

describe('coming back to a profile', () => {
  const away = async () => {
    const view = await visit('/p/tara', showing(badge()))
    expect(list()).toBeInTheDocument()
    await go(view, '/how-it-works')
    return view
  }
  it('holds a remembered badge back until the service confirms it', async () => {
    const view = await away()
    const waiting = hold()
    await go(view, -1)
    expect(screen.getByRole('heading', { level: 1, name: 'Tara Rao' })).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('@tara')
    await act(async () => { waiting[0](showing(badge())) })
    await pass()
    expect(list()).toBeInTheDocument()
  })
  it('never shows one that was hidden meanwhile', async () => {
    const view = await away()
    const waiting = hold()
    await go(view, -1)
    expect(document.body).not.toHaveTextContent('@tara')
    await act(async () => { waiting[0](showing()) })
    await pass()
    expect(document.body).not.toHaveTextContent('@tara')
  })
  it('doesn’t take an answer from before they came back', async () => {
    const view = await away()
    const waiting = hold()
    fireEvent(window, new Event('focus'))
    await go(view, -1)
    expect(waiting).toHaveLength(2)
    await act(async () => { waiting[0](showing(badge())) })
    await pass()
    expect(document.body).not.toHaveTextContent('@tara')
    await act(async () => { waiting[1](showing()) })
    await pass()
    expect(document.body).not.toHaveTextContent('@tara')
  })
  it('keeps it back while the service can’t be reached, and shows it once it can', async () => {
    const view = await away()
    server.on('GET state', () => fail(503, 'X', 'Not now.'))
    await go(view, -1)
    await pass()
    expect(document.body).not.toHaveTextContent('@tara')
    server.handlers.clear()
    await pass(GUEST_MS)
    expect(list()).toBeInTheDocument()
  })
  it('checks again when the browser restores the whole page', async () => {
    await visit('/p/tara', showing(badge()))
    const waiting = hold()
    act(() => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
    expect(document.body).not.toHaveTextContent('@tara')
    await act(async () => { for (const answer of waiting) answer(showing()) })
    await pass()
    expect(document.body).not.toHaveTextContent('@tara')
  })
})

describe('a badge that runs out', () => {
  it('goes on time, even with the service out of reach', async () => {
    await visit('/p/tara', showing(badge({ expiresAt: at(5 * minutes) }), channel))
    server.on('GET state', () => fail(503, 'X', 'Not now.'))
    await pass(5 * minutes - 1000)
    expect(screen.getByText('@tara')).toBeInTheDocument()
    await pass(1500)
    expect(screen.queryByText('@tara')).toBeNull()
    expect(screen.getByText('Tara Films')).toBeInTheDocument()
  })
  it('goes for a member too', async () => {
    await visit('/p/tara', { ...showing(badge({ expiresAt: at(3000) })), me: { ...mira, demo: false } })
    expect(list()).toBeInTheDocument()
    await pass(3500)
    expect(list()).toBeNull()
    expect(reads()).toBe(1)
  })
  it('is never shown from an old answer', async () => {
    await visit('/p/tara', showing(badge({ expiresAt: at(-1) })))
    expect(list()).toBeNull()
  })
  it('waits calmly when the date is further off than one timer can hold', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout')
    await visit('/p/tara', showing(badge({ expiresAt: at(28 * day) })))
    timers.mockClear()
    await pass(5000)
    expect(timers.mock.calls.length).toBeLessThan(5)
    expect(list()).toBeInTheDocument()
  })
  it('is noticed when a sleeping computer wakes', async () => {
    await visit('/p/tara', showing(badge({ expiresAt: at(30 * minutes) })))
    hold()
    // Timers stand still during sleep. The clock doesn’t.
    vi.setSystemTime(start.getTime() + 40 * minutes)
    fireEvent(document, new Event('visibilitychange'))
    await pass()
    expect(list()).toBeNull()
  })
})

describe('changing who sees a link that has changed elsewhere', () => {
  const link = (over: Partial<SocialConnection> = {}): SocialConnection => ({ ...badge(), label: '@mira.makes', id: 'link1', method: 'dm', visible: false, ...over })
  const mine = (...connections: SocialConnection[]) => released({ me: { ...mira, demo: false }, social: real, connections })
  const route = 'POST me/social/visibility'
  const toggle = () => screen.getByRole('checkbox', { name: /Show @mira\.makes on my profile/ })
  const press = async () => {
    toggle().focus()
    fireEvent.click(toggle())
    await pass()
  }
  /** The first few pages load on demand, which takes real time. */
  const settle = async (path: string, state: Partial<Snapshot>) => {
    vi.useRealTimers()
    open(path, state)
    await screen.findByRole('group', { name: 'Your linked accounts' })
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: start })
  }
  it.each([
    ['/settings', 410, 'SOCIAL_EXPIRED'], ['/settings', 404, 'NOT_FOUND'], ['/connect', 410, 'SOCIAL_EXPIRED'], ['/connect', 404, 'NOT_FOUND'],
  ])('takes a lost link off the list in %s after a %i', async (path, status, code) => {
    await settle(path, mine(link()))
    server.on(route, () => {
      server.state = { ...server.state, connections: [] }
      return fail(status, code, 'raw')
    })
    await press()
    expect(screen.queryByRole('checkbox', { name: /@mira\.makes/ })).toBeNull()
    const box = screen.getByRole('group', { name: 'Your linked accounts' })
    expect(within(box).getByRole('status')).toHaveTextContent('@mira.makes is no longer connected. Connect it again if you want to show it.')
    expect(box).toHaveFocus()
    expect(screen.queryByText('raw')).toBeNull()
  })
  it('says so when it can’t check, and recovers on request', async () => {
    await settle('/settings', mine(link()))
    server.on(route, () => fail(410, 'SOCIAL_EXPIRED', 'raw'))
    server.on('GET state', () => fail(503, 'X', 'Not now.'))
    await press()
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn’t check @mira\.makes.*out of date/)
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await pass()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    server.handlers.clear()
    server.state = { ...server.state, connections: [] }
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await pass()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('checkbox', { name: /@mira\.makes/ })).toBeNull()
    expect(screen.getByRole('group', { name: 'Your linked accounts' })).toHaveFocus()
  })
  it('drops the notice when a regular refresh gets through first', async () => {
    await settle('/settings', mine(link()))
    server.on(route, () => fail(404, 'NOT_FOUND', 'raw'))
    server.on('GET state', () => fail(503, 'X', 'Not now.'))
    await press()
    expect(screen.getByRole('alert')).toBeInTheDocument()
    server.handlers.clear()
    server.state = { ...server.state, connections: [] }
    fireEvent(window, new Event('focus'))
    await pass()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(/is no longer connected/)).toBeInTheDocument()
  })
  it('catches up after another tab got there first', async () => {
    await settle('/settings', mine(link()))
    server.on(route, () => {
      server.state = { ...server.state, connections: [link({ visible: true })] }
      return fail(409, 'CONFLICT', 'Another tab changed visibility. Try again.')
    })
    await press()
    expect(toggle()).toBeChecked()
    expect(screen.getByText('Another tab changed visibility. Try again.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('hides without conditions, and sends one check at a time', async () => {
    await settle('/settings', mine(link()))
    let finish = () => {}
    server.on<{ visible: boolean }>(route, ({ visible }) => visible
      ? new Promise(resolve => { finish = () => resolve({ connections: [link({ visible })] }) })
      : { connections: [link({ visible })] })
    await press()
    await press()
    expect(server.sent(route)).toEqual([{ id: 'link1', visible: true }])
    expect(toggle()).not.toBeChecked()
    expect(screen.getByText(/Checking that you still have access/)).toBeInTheDocument()
    await act(async () => { finish() })
    await pass()
    expect(server.sent(route)).toHaveLength(1)
    expect(toggle()).toBeChecked()
    await press()
    expect(server.sent(route)).toHaveLength(2)
    expect(server.sent(route)[1]).toEqual({ id: 'link1', visible: false })
    expect(toggle()).not.toBeChecked()
  })
  it('keeps the link when the platform just isn’t answering', async () => {
    await settle('/settings', mine(link()))
    server.on(route, () => fail(503, 'SOCIAL_UNAVAILABLE', 'Please try again later.'))
    const before = reads()
    await press()
    expect(screen.getByText('Please try again later.')).toBeInTheDocument()
    expect(toggle()).not.toBeChecked()
    expect(reads()).toBe(before)
  })
  it('says what showing will check, only where it’s true', async () => {
    const words = /we check .* If not, the link is deleted/
    await settle('/settings', mine(link(), link({ id: 'link2', provider: 'youtube', label: 'Mira Makes', method: 'youtube' })))
    expect(screen.getAllByText(words).map(p => p.textContent)).toEqual([
      'Before showing it, we check that Instagram still gives this username for it. If not, the link is deleted.',
      'Before showing it, we check with Google that you still manage this channel. If not, the link is deleted.',
    ])
    for (const connections of [[link({ visible: true })], [link({ method: 'instagram' })], [link({ practice: true })]]) {
      server.state = { ...server.state, connections }
      fireEvent(window, new Event('focus'))
      await pass()
      expect(screen.queryByText(words)).toBeNull()
    }
  })
})
