// @vitest-environment jsdom
import { screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Collab, HistoryItem, Notice } from '../../../shared/contracts.ts'
import { addMonths, bookings, schedule, weeks } from '../lib/calendar.ts'
import { describe as sentence } from '../lib/notices.ts'
import { ledger, statement, totals } from '../lib/wallet.ts'
import { brief, cafe, collab, gift, mira, open, released, server, snapshot, tara, terms } from './kit.test.util.tsx'

const step = (action: HistoryItem['action'], actorId = 'cafe', at = '2026-12-11T10:00:00.000Z'): HistoryItem => ({ action, actorId, at })
const agreed = (id: string, over: Partial<Collab> = {}, ...more: HistoryItem[]) => {
  const base = collab(id, { stage: 'active', ...over })
  return { ...base, history: [...base.history, step('accept'), ...more] }
}
const notice = (id: string, over: Partial<Notice> = {}): Notice => ({
  id, kind: 'project', at: '2026-12-12T10:00:00.000Z', read: false, collabId: 'c1', actorId: 'cafe', action: 'accept', ...over,
})

describe('the member menu', () => {
  it('lists every section in order and marks the current one', async () => {
    const { user } = open('/workspace', { me: mira, collabs: [collab('c1', { unread: true })] })
    const menu = await screen.findByRole('navigation', { name: 'Your account' })
    expect(within(menu).getAllByRole('link').slice(0, 7).map(a => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Home', '/workspace'], ['Discover', '/creators'], ['Casting calls', '/briefs'], ['Bookings', '/bookings'],
      ['Messages 1 unread', '/inbox'], ['Wallet', '/wallet'], ['Profile', '/p/mira'],
    ])
    expect(within(menu).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
    await user.click(within(menu).getByRole('link', { name: 'Discover' }))
    await user.click(within(await screen.findByRole('navigation', { name: 'Discover' })).getByRole('link', { name: 'Brands' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Brands' })).toBeInTheDocument()
    expect(within(menu).getByRole('link', { name: 'Discover' })).toHaveAttribute('aria-current', 'page')
    await user.click(within(menu).getByRole('link', { name: 'Profile' }))
    await waitFor(() => expect(within(menu).getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page'))
    expect(within(menu).getByRole('link', { name: 'Discover' })).not.toHaveAttribute('aria-current')
  })
  it('keeps guests on the public header', async () => {
    open('/creators')
    await screen.findByRole('heading', { level: 1, name: 'Creators' })
    expect(screen.queryByRole('navigation', { name: 'Your account' })).toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Discover' })).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Casting calls' })).toBeInTheDocument()
  })
  it('sends guests through login to reach private sections', async () => {
    for (const path of ['/bookings', '/wallet', '/notifications', '/briefs/yours']) {
      const page = open(path)
      await waitFor(() => expect(page.at()).toBe(`/login?next=${encodeURIComponent(path)}`))
      page.unmount()
    }
  })
})

describe('casting calls', () => {
  it('keeps your own calls and applications beside the open ones', async () => {
    const { user } = open('/briefs', {
      me: mira, briefs: [brief('b1'), brief('b2', { ownerId: 'mira', title: 'Zine swap', applicants: 2 }), brief('b3', { ownerId: 'mira', title: 'Old swap', open: false })],
      collabs: [collab('c1', { briefId: 'b1' })],
    })
    await user.click(await screen.findByRole('link', { name: 'Your calls (2)' }))
    expect(within(await screen.findByRole('region', { name: 'Open calls' })).getByText('2 applicants')).toBeInTheDocument()
    expect(within(await screen.findByRole('region', { name: 'Closed' })).getByRole('link', { name: 'Old swap' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Applied (1)' }))
    expect(await screen.findByRole('link', { name: 'Tasting film' })).toHaveAttribute('href', '/inbox/c1')
  })
  it('explains the empty sides, and that brands can’t apply', async () => {
    const mine = open('/briefs/yours', { me: cafe, briefs: [] })
    expect(await screen.findByText('You haven’t posted a call')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Applied/ })).toBeNull()
    mine.unmount()
    const none = open('/briefs/applied', { me: mira })
    expect(await screen.findByText(/follow the answer here/)).toBeInTheDocument()
    none.unmount()
    open('/briefs/applied', { me: cafe })
    expect(await screen.findByText('Only creators can apply to calls.')).toBeInTheDocument()
  })
})

describe('bookings', () => {
  it('counts only agreed projects and orders them by due date', () => {
    const today = '2026-12-15'
    const on = (id: string, due: string, over: Partial<Collab> = {}) => agreed(id, { terms: { ...terms, due }, ...over })
    const { ahead, past } = bookings([
      collab('offer'), on('later', '2027-01-30'), on('late', '2026-12-14'), on('soon', '2026-12-22'),
      on('sent', '2026-12-10', { stage: 'submitted' }), on('done', '2026-12-01', { stage: 'completed' }), collab('no', { stage: 'declined' }),
    ])
    expect(past.map(c => c.id)).toEqual(['done'])
    const groups = schedule(ahead, today)
    // Work already handed over isn’t late, whatever the date says.
    expect([groups.late, groups.soon, groups.later].map(g => g.map(c => c.id))).toEqual([['late'], ['sent', 'soon'], ['later']])
  })
  it('lays months out from Monday across a year end and a leap day', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(weeks('2026-12')[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(weeks('2028-02').flat().filter(Boolean)).toHaveLength(29)
    for (const week of weeks('2027-02')) expect(week).toHaveLength(7)
  })
  it('shows the agenda, picks a day on the calendar and keeps past work', async () => {
    const { user } = open('/bookings', { me: mira, collabs: [
      collab('ask', { senderId: 'cafe' }), agreed('c1'), agreed('c2', { title: 'Second film', terms: { ...terms, due: '2035-05-20' } }),
      agreed('c3', { title: 'Finished film', stage: 'completed', cashReceived: true, perkReceived: true }),
    ] })
    expect(await screen.findByText(/1 offer needs your answer/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Later' })).getAllByRole('link').map(a => a.textContent)).toEqual(['Tasting film', 'Second film'])
    expect(screen.getByRole('heading', { name: 'May 2035' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /20 May, 1 booking/ }))
    expect(screen.queryByRole('link', { name: 'Tasting film' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Second film' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show every date' }))
    expect(screen.getByRole('link', { name: 'Tasting film' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(screen.getByRole('heading', { name: 'June 2035' })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Past (1)' }))
    expect(screen.getByRole('link', { name: 'Finished film' })).toHaveAttribute('href', '/inbox/c3')
  })
  it('points somewhere useful when empty', async () => {
    const creator = open('/bookings', { me: mira })
    expect(await screen.findByRole('link', { name: 'See casting calls' })).toBeInTheDocument()
    creator.unmount()
    open('/bookings', { me: cafe })
    expect(await screen.findByRole('link', { name: 'Post a call' })).toBeInTheDocument()
  })
})

describe('wallet', () => {
  const paid = { ...terms, mode: 'paid' as const, perk: '' }
  it('separates what arrived, what’s waiting and what’s ahead, by direction and currency', () => {
    const entries = ledger([
      collab('offer'),
      agreed('got', { stage: 'completed', cashReceived: true, terms: { ...paid, fee: 0.1 } }, step('cash-received', 'mira', '2026-12-20T20:00:00.000Z')),
      agreed('got2', { stage: 'completed', cashReceived: true, terms: { ...paid, fee: 0.2 } }),
      agreed('wait', { stage: 'completed', terms: { ...paid, fee: 320, currency: 'USD' } }),
      agreed('ahead', { terms }),
      agreed('stopped', { stage: 'cancelled', terms: paid }),
      agreed('kept', { stage: 'cancelled', cashReceived: true, terms: { ...paid, fee: 50 } }),
      agreed('back', { stage: 'completed', terms: paid, payment: { status: 'refunded', reference: 'r', updatedAt: '2026-12-21T00:00:00.000Z', mode: 'live' } }),
      agreed('trial', { stage: 'completed', cashReceived: true, terms: paid, payment: { status: 'settled', reference: 't', updatedAt: '2026-12-21T00:00:00.000Z', mode: 'test' } }),
      agreed('out', { makerId: 'cafe', stage: 'completed', terms: paid }),
    ], 'mira')
    const coming = entries.filter(e => e.incoming)
    expect(totals(coming, 'confirmed')).toEqual([['INR', 50.3]])
    expect(totals(coming, 'waiting')).toEqual([['USD', 320]])
    expect(totals(coming, 'ahead')).toEqual([['INR', 8000]])
    expect(totals(coming, 'returned')).toEqual([['INR', 8000]])
    expect(entries.filter(e => !e.incoming).map(e => e.key)).toEqual(['out:cash'])
    expect(entries.map(e => e.key)).not.toContain('stopped:cash')
    expect(entries.find(e => e.key === 'got:cash')?.at).toBe('2026-12-20T20:00:00.000Z')
    expect(entries.find(e => e.key === 'ahead:perk')).toMatchObject({ fee: null, state: 'ahead' })
  })
  it('exports a statement that can’t run as a formula', () => {
    const csv = statement(ledger([agreed('c1', { title: '=HYPERLINK("https://x.test")', terms: { ...paid, fee: 8000.5 } })], 'mira'), () => '@cafe')
    expect(csv).toContain(`"'=HYPERLINK(""https://x.test"")"`)
    expect(csv).toContain(`"'@cafe"`)
    expect(csv).toContain('"8000.5","INR"')
  })
  it('shows totals and entries, and never claims a balance', async () => {
    const saved = vi.fn(() => 'blob:x')
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: saved, revokeObjectURL: vi.fn() }))
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { user } = open('/wallet', { me: mira, collabs: [agreed('c1', { stage: 'completed' }), agreed('c2', { title: 'A stay', terms: gift })] })
    expect(await screen.findByText(/there’s no balance here/)).toBeInTheDocument()
    const coming = screen.getByRole('region', { name: 'Coming in' })
    expect(within(coming).getByText('Waiting for').nextSibling).toHaveTextContent('₹8,000')
    expect(screen.queryByRole('region', { name: 'Going out' })).toBeNull()
    expect(screen.getByRole('link', { name: 'A stay' })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Not confirmed' }))
    expect(screen.queryByRole('link', { name: 'A stay' })).toBeNull()
    await user.click(screen.getByRole('radio', { name: 'Confirmed' }))
    expect(screen.getByText('Nothing here right now.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Download as CSV' }))
    expect(saved).toHaveBeenCalledOnce()
    click.mockRestore()
  })
  it('explains payouts on a site with hosted checkout, and an empty wallet', async () => {
    const unlinked = open('/wallet', released({ me: { ...mira, demo: false } }))
    expect(await screen.findByText(/payout account isn’t linked yet/)).toBeInTheDocument()
    expect(screen.getByText('Nothing agreed yet')).toBeInTheDocument()
    unlinked.unmount()
    open('/wallet', released({ me: { ...mira, demo: false }, payoutLinked: true }))
    expect(await screen.findByText(/payout account is linked/)).toBeInTheDocument()
  })
})

describe('notifications', () => {
  it('says each kind plainly and leads to the right place', () => {
    const known = snapshot({ me: mira, collabs: [collab('c1'), collab('c2', { senderId: 'tara', recipientId: 'mira', briefId: 'b2', title: 'Zine swap' }), collab('c3', { terms: gift })] })
    const said = (over: Partial<Notice>) => { const { text, to } = sentence(notice('n', over), known); return [text, to] }
    expect(said({})).toEqual(['Loop Cafe accepted your terms', '/inbox/c1'])
    expect(said({ action: 'propose' })).toEqual(['Loop Cafe sent you an offer', '/inbox/c1'])
    expect(said({ action: 'propose', collabId: 'c2', actorId: 'tara' })).toEqual(['Tara applied to your call', '/inbox/c2'])
    expect(said({ action: 'message', count: 1 })[0]).toBe('Loop Cafe sent you a message')
    expect(said({ action: 'message', count: 3 })[0]).toBe('Loop Cafe sent you 3 messages')
    expect(said({ kind: 'due', inDays: 2 })[0]).toBe('Your work is due in 2 days')
    expect(said({ kind: 'due', inDays: 1 })[0]).toBe('Your work is due tomorrow')
    expect(said({ kind: 'due', inDays: 0 })[0]).toBe('Your work is due today')
    expect(said({ kind: 'due', inDays: -1, collabId: 'c3' })[0]).toBe('A gift you’re sending is past its due date')
    expect(said({ kind: 'call', briefId: 'b1' })).toEqual(['Loop Cafe posted a call in your craft', '/briefs/b1'])
    expect(said({ kind: 'payment', payment: 'settled' })[0]).toBe('A payment has settled')
    expect(said({ kind: 'payment', payment: 'disputed' })[0]).toBe('A payment is being disputed')
    expect(said({ kind: 'payment', payment: 'refunded' })[0]).toBe('A payment was refunded')
    expect(said({ kind: 'payment', payment: 'partially_refunded' })[0]).toBe('Part of a payment was refunded')
    expect(said({ kind: 'link', provider: 'youtube' })).toEqual(['Your YouTube connection runs out soon', '/connect'])
    expect(said({ kind: 'check' })[1]).toBe('/settings')
    expect(said({ kind: 'support' })[1]).toBe('/support')
    expect(said({ kind: 'closed' })[0]).toMatch(/Support closed/)
    // Someone or something since removed.
    expect(said({ actorId: 'gone', collabId: 'gone' })).toEqual(['A member accepted your terms', '/inbox'])
  })
  it('counts on the bell and the tab, reads on opening, and keeps what was new marked', async () => {
    const list = [notice('n1'), notice('n2', { at: '2026-12-11T10:00:00.000Z', read: true, action: 'counter' })]
    server.on('POST me/notices/read', () => ({ notices: list.map(n => ({ ...n, read: true })) }))
    const { user } = open('/workspace', { me: mira, collabs: [collab('c1')], notices: list, noticePrefs: { calls: true, reminders: true } })
    await waitFor(() => expect(document.title).toBe('(1) Home | Featfolk'))
    await user.click(screen.getByRole('link', { name: 'Notifications 1 unread' }))
    const fresh = await screen.findByRole('region', { name: 'New' })
    expect(within(fresh).getByRole('link', { name: 'Loop Cafe accepted your terms, new' })).toHaveAttribute('href', '/inbox/c1')
    expect(within(screen.getByRole('region', { name: 'Earlier' })).getByRole('link', { name: 'Loop Cafe sent new terms' })).toBeInTheDocument()
    await screen.findByRole('link', { name: 'Notifications' })
    expect(server.sent('POST me/notices/read')).toContainEqual({ through: '2026-12-12T10:00:00.000Z' })
    expect(screen.getByRole('region', { name: 'New' })).toBeInTheDocument()
    expect(document.title).toBe('Notifications | Featfolk')
  })
  it('saves what to hear about', async () => {
    server.on('PUT me/notices', (noticePrefs: { calls: boolean, reminders: boolean }) => ({ noticePrefs }))
    const { user } = open('/notifications', { me: mira, notices: [], noticePrefs: { calls: true, reminders: true } })
    expect(await screen.findByText('Nothing new')).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: /New casting calls/ }))
    await waitFor(() => expect(server.sent('PUT me/notices')).toEqual([{ calls: false, reminders: true }]))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /New casting calls/ })).not.toBeChecked())
    await user.click(screen.getByRole('checkbox', { name: /Due date/ }))
    await waitFor(() => expect(server.sent('PUT me/notices')).toHaveLength(2))
  })
  it('announces an arrival once, but not what was already there or is open on screen', async () => {
    const old = notice('n1')
    const elsewhere = open('/creators', { me: mira, collabs: [collab('c1')], notices: [old] })
    await screen.findByRole('heading', { level: 1, name: 'Creators' })
    const arrive = (...notices: Notice[]) => {
      server.state = { ...server.state, notices }
      window.dispatchEvent(new Event('focus'))
    }
    expect(screen.queryByText('Loop Cafe accepted your terms')).toBeNull()
    arrive(notice('n2', { action: 'counter' }), old)
    expect(await screen.findByText('Loop Cafe sent new terms')).toBeInTheDocument()
    arrive(notice('n4', { action: 'submit' }), notice('n3', { action: 'revise' }), old)
    expect(await screen.findByText('2 new notifications')).toBeInTheDocument()
    elsewhere.unmount()
    open('/inbox/c1', { me: mira, collabs: [collab('c1')], notices: [old] })
    await screen.findByRole('heading', { level: 1, name: 'Tasting film' })
    arrive(notice('n5', { action: 'counter' }), old)
    await waitFor(() => expect(document.title).toMatch(/^\(2\)/))
    expect(screen.queryByText('Loop Cafe sent new terms')).toBeNull()
  })
})

it('finds a conversation by person, project or message, including finished ones', async () => {
  const { user } = open('/inbox', { me: mira, profiles: [tara, cafe], collabs: [
    collab('c1'), collab('c2', { recipientId: 'tara', title: 'Zine swap', stage: 'declined' }),
  ] })
  const search = await screen.findByRole('searchbox', { name: 'Search messages' })
  await user.type(search, 'TARA')
  expect(screen.getByRole('link', { name: 'Zine swap' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Tasting film' })).toBeNull()
  await user.clear(search)
  await user.type(search, 'first note')
  expect(screen.getByRole('link', { name: 'Tasting film' })).toBeInTheDocument()
  await user.clear(search)
  await user.type(search, 'nothing like it')
  expect(screen.getByText('No conversation matches that.')).toBeInTheDocument()
})
