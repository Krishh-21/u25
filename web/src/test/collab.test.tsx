// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Collab, Decision, Proposal } from '../../../shared/contracts.ts'
import { cafe, collab, fail, gift, kabir, mira, open, server, snapshot, tara, terms } from './kit.test.util.tsx'

const events = 'POST collabs/c1/events'
const thread = (me: typeof mira, over: Partial<Collab> = {}) => open('/inbox/c1', { me, collabs: [collab('c1', over)] })
const sent = () => server.sent<Decision>(events)

describe('making an offer', () => {
  it('asks a brand for a perk, with the creator as maker', async () => {
    const { user, at } = open('/propose/cafe', { me: mira })
    server.on('POST collabs', () => snapshot({ me: mira, collabs: [collab('c1')] }))
    await user.click(await screen.findByRole('button', { name: 'Send offer' }))
    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription(/3 characters/)
    await user.type(screen.getByLabelText('Title'), 'Long weekend stay')
    await user.type(screen.getByLabelText('Message'), 'Could I visit?')
    await user.click(screen.getByRole('radio', { name: /^Gift/ }))
    expect(screen.queryByLabelText('The work')).toBeNull()
    await user.type(screen.getByLabelText('The perk'), 'Two night stay')
    await user.type(screen.getByLabelText('Arrives by'), '2035-05-01')
    await user.click(screen.getByRole('button', { name: 'Send offer' }))
    await waitFor(() => expect(at()).toBe('/inbox/c1'))
    expect(server.sent<Proposal>('POST collabs')).toEqual([{
      recipientId: 'cafe', makerId: 'mira', title: 'Long weekend stay', message: 'Could I visit?', terms: gift,
    }])
  })
  it('lets peers choose who makes the work and keeps the draft after an error', async () => {
    const { user } = open('/propose/tara', { me: mira })
    server.on('POST collabs', () => fail(500, 'X', 'Try that once more.'))
    await user.click(await screen.findByRole('radio', { name: /Tara makes it/ }))
    await user.click(screen.getByRole('radio', { name: /^Paid + perks|^Paid \+ perks/ }))
    await user.type(screen.getByLabelText('Title'), 'Poster shoot')
    await user.type(screen.getByLabelText('Message'), 'You style, I shoot')
    await user.type(screen.getByLabelText('Fee'), '8000')
    await user.type(screen.getByLabelText('When it’s paid'), terms.payment)
    await user.type(screen.getByLabelText('The perk'), terms.perk)
    await user.type(screen.getByLabelText('The work'), terms.work)
    await user.type(screen.getByLabelText('Usage rights'), terms.rights)
    await user.type(screen.getByLabelText(/^Credit/), terms.credit)
    await user.type(screen.getByLabelText('Due'), '2035-05-01')
    await user.click(screen.getByRole('checkbox', { name: /public post/i }))
    expect(screen.getByText(/advertising rules/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Send offer' }))
    expect(await screen.findByText('Try that once more.')).toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveValue('Poster shoot')
    expect(server.sent<Proposal>('POST collabs')[0]).toMatchObject({ makerId: 'tara', terms: { ...terms, revisions: 1 } })
  })
  it('respects accepted deal types, paused requests and drafts', async () => {
    const paused = open('/propose/kabir', { me: mira })
    expect(await screen.findByText(/isn’t taking direct requests/)).toBeInTheDocument()
    paused.unmount()
    const paidOnly = open('/propose/kabir', { me: cafe, profiles: [{ ...kabir, available: true }] })
    expect(await screen.findByRole('radio', { name: /^Paid/ })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /^Gift/ })).toBeNull()
    paidOnly.unmount()
    open('/propose/tara', { me: { ...mira, published: false } })
    expect(await screen.findByRole('link', { name: 'Finish your profile' })).toHaveAttribute('href', '/onboarding?next=%2Fpropose%2Ftara')
  })
  it('takes over a brief when a creator suggests different terms', async () => {
    const { user } = open('/briefs/b1/apply', { me: mira })
    await user.click(await screen.findByRole('radio', { name: /Suggest changes/ }))
    await user.clear(screen.getByLabelText('Fee'))
    await user.type(screen.getByLabelText('Fee'), '9000')
    await user.type(screen.getByLabelText('Your pitch'), 'For a little more')
    await user.click(screen.getByRole('button', { name: 'Send application' }))
    await waitFor(() => expect(server.sent<Proposal>('POST collabs')[0].terms.fee).toBe(9000))
  })
})

describe('negotiation', () => {
  it('accepts exactly the version on screen', async () => {
    const { user } = thread(cafe, { version: 3, unread: true })
    await waitFor(() => expect(server.sent('PUT collabs/c1/read')).toEqual([{ version: 3 }]))
    server.on(events, () => ({ collabs: [collab('c1', { stage: 'active', version: 4 })] }))
    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    const dialog = await screen.findByRole('dialog', { name: /Agree to these terms/ })
    expect(within(dialog).getByText('₹8,000')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Accept these terms' }))
    await waitFor(() => expect(sent()).toEqual([{ action: 'accept', version: 3 }]))
    expect(await screen.findByLabelText('Message')).toBeInTheDocument()
  })
  it('counters with new terms and reasons', async () => {
    const { user } = thread(cafe)
    await user.click(await screen.findByRole('button', { name: 'Counter' }))
    const dialog = await screen.findByRole('dialog', { name: 'Counter with new terms' })
    await user.clear(within(dialog).getByLabelText('Fee'))
    await user.type(within(dialog).getByLabelText('Fee'), '9000')
    await user.type(within(dialog).getByLabelText('Why the change?'), 'More days')
    await user.click(within(dialog).getByRole('button', { name: 'Send counter' }))
    await waitFor(() => expect(sent()).toEqual([{ action: 'counter', version: 1, text: 'More days', terms: { ...terms, fee: 9000 } }]))
  })
  it('shows what moved between versions', async () => {
    thread(mira, {
      proposerId: 'cafe', version: 2, terms: { ...terms, fee: 9000 },
      history: [
        { action: 'propose', actorId: 'mira', at: '2026-12-10T10:00:00Z', text: 'Hi', terms },
        { action: 'counter', actorId: 'cafe', at: '2026-12-11T10:00:00Z', text: 'More days', terms: { ...terms, fee: 9000 } },
      ],
    })
    const sheet = await screen.findByRole('region', { name: 'Terms on the table' })
    expect(within(sheet).getByText('₹9,000')).toBeInTheDocument()
    expect(within(sheet).getByText('₹8,000').closest('del')).toBeInTheDocument()
  })
  it('refreshes and explains when someone got there first', async () => {
    const { user } = thread(cafe)
    server.on(events, () => {
      server.state = { ...server.state, collabs: [collab('c1', { stage: 'withdrawn', version: 2 })] }
      return fail(409, 'STALE', 'This changed. Reload first.')
    })
    await user.click(await screen.findByRole('button', { name: 'Decline' }))
    await user.click(await screen.findByRole('button', { name: 'Decline offer' }))
    expect((await screen.findAllByText('This changed. Reload first.')).length).toBeGreaterThan(0)
    expect(await screen.findByText(/withdrew this offer/)).toBeInTheDocument()
  })
  it('lets the proposer withdraw and nothing more', async () => {
    const { user } = thread(mira)
    expect(await screen.findByRole('button', { name: 'Withdraw' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull()
    expect(screen.queryByLabelText('Message')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Withdraw' }))
    await user.click(await screen.findByRole('button', { name: 'Withdraw offer' }))
    await waitFor(() => expect(sent()).toEqual([{ action: 'withdraw', version: 1 }]))
  })
  it('asks for a new date when terms expired', async () => {
    thread(cafe, { terms: { ...terms, due: '2020-01-01' } })
    expect(await screen.findByText(/due date has passed/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Counter' })).toBeInTheDocument()
  })
})

describe('the work', () => {
  it('sends a link, then a message, keeping text on failure', async () => {
    const { user } = thread(mira, { stage: 'active', version: 2 })
    await user.click(await screen.findByRole('button', { name: 'Share the work' }))
    const dialog = await screen.findByRole('dialog', { name: 'Share the work' })
    await user.type(within(dialog).getByLabelText('Link to the work'), 'http://bad.test')
    await user.click(within(dialog).getByRole('button', { name: 'Send work' }))
    expect(within(dialog).getByLabelText('Link to the work')).toHaveAccessibleDescription(/https/)
    await user.clear(within(dialog).getByLabelText('Link to the work'))
    await user.type(within(dialog).getByLabelText('Link to the work'), 'https://a.test/cut')
    await user.click(within(dialog).getByRole('button', { name: 'Send work' }))
    await waitFor(() => expect(sent()).toEqual([{ action: 'submit', version: 2, url: 'https://a.test/cut' }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    server.on(events, () => fail(500, 'X', 'Not sent.'))
    await user.type(screen.getByLabelText('Message'), 'Hello there')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText('Not sent.')).toBeInTheDocument()
    expect(screen.getByLabelText('Message')).toHaveValue('Hello there')
    server.on(events, () => ({}))
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue(''))
  })
  it('lets the partner approve or use a revision', async () => {
    const { user } = thread(cafe, { stage: 'submitted', version: 5 })
    await user.click(await screen.findByRole('button', { name: 'Ask for changes' }))
    await user.type(await screen.findByLabelText('What should change?'), 'Shorter opening')
    await user.click(screen.getByRole('button', { name: 'Send notes' }))
    await waitFor(() => expect(sent()[0]).toEqual({ action: 'revise', version: 5, text: 'Shorter opening' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await user.click(screen.getByRole('button', { name: 'Approve work' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, approve' }))
    await waitFor(() => expect(sent()[1]).toEqual({ action: 'complete', version: 5 }))
  })
  it('keeps payment unconfirmed until the maker says so', async () => {
    const partner = thread(cafe, { stage: 'completed' })
    expect(await screen.findByText(/waiting for Mira to confirm/i)).toBeInTheDocument()
    partner.unmount()
    const { user } = thread(mira, { stage: 'completed', version: 7 })
    await user.click(await screen.findByRole('button', { name: 'I received the payment' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, I have it' }))
    await waitFor(() => expect(sent()).toEqual([{ action: 'cash-received', version: 7 }]))
  })
  it('completes a gift on receipt', async () => {
    const { user } = thread(mira, { stage: 'active', terms: gift })
    expect(await screen.findByRole('button', { name: 'I received the gift' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share the work' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'I received the gift' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, I have it' }))
    await waitFor(() => expect(sent()).toEqual([{ action: 'perk-received', version: 1 }]))
  })
  it('needs both people to cancel', async () => {
    const asking = thread(mira, { stage: 'active' })
    await asking.user.click(await screen.findByRole('button', { name: 'Ask to cancel' }))
    await asking.user.type(await screen.findByLabelText('Why do you need to stop?'), 'Travel fell through')
    await asking.user.click(screen.getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(sent()[0]).toEqual({ action: 'cancel-request', version: 1, text: 'Travel fell through' }))
    asking.unmount()
    const { user } = thread(mira, { stage: 'active', cancelBy: 'cafe' })
    server.calls = []
    await user.click(await screen.findByRole('button', { name: 'Keep going' }))
    await waitFor(() => expect(sent()[0]).toEqual({ action: 'cancel-reject', version: 1 }))
    await user.click(screen.getByRole('button', { name: 'Agree to cancel' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, cancel' }))
    await waitFor(() => expect(sent()[1]).toEqual({ action: 'cancel-accept', version: 1 }))
  })
  it('collects one public review', async () => {
    const { user } = thread(cafe, { stage: 'completed' })
    await user.click(await screen.findByRole('button', { name: 'Leave a review' }))
    const dialog = await screen.findByRole('dialog', { name: /Review Mira/ })
    await user.click(within(dialog).getByRole('button', { name: 'Publish review' }))
    expect(within(dialog).getByText('Choose a rating.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('radio', { name: '4 stars' }))
    await user.type(within(dialog).getByLabelText('How was it to work together?'), 'Sharp and kind')
    await user.click(within(dialog).getByRole('button', { name: 'Publish review' }))
    await waitFor(() => expect(sent()).toEqual([{ action: 'review', version: 1, stars: 4, text: 'Sharp and kind' }]))
  })
  it('shows a blocked project as a record', async () => {
    thread(mira, { stage: 'active', blocked: true })
    expect(await screen.findByText(/read-only/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share the work' })).toBeNull()
    expect(screen.getByText('Hello from the first note')).toBeInTheDocument()
  })
})

describe('inbox', () => {
  it('groups by whose move it is', async () => {
    const { user, at } = open('/inbox', { me: cafe, collabs: [
      collab('c1', { title: 'Needs an answer' }), collab('c2', { title: 'Already going', stage: 'active' }), collab('c3', { title: 'Old one', stage: 'declined' }),
    ] })
    expect(await screen.findByRole('link', { name: /Needs an answer/ })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Past/ }))
    expect(screen.queryByRole('link', { name: /Needs an answer/ })).toBeNull()
    await user.click(screen.getByRole('link', { name: /Old one/ }))
    expect(at()).toBe('/inbox/c3')
  })
  it('explains an empty inbox and a missing thread', async () => {
    const empty = open('/inbox', { me: tara })
    expect(await screen.findByRole('heading', { name: /Nothing here yet/ })).toBeInTheDocument()
    empty.unmount()
    open('/inbox/none', { me: tara })
    expect(await screen.findByRole('heading', { name: /can’t find that conversation/ })).toBeInTheDocument()
  })
})

describe('a decision left open while the project moves on', () => {
  const work = (n: number) => ({ action: 'submit' as const, actorId: 'mira', at: `2026-12-1${n}T10:00:00Z`, url: `https://a.test/cut-${n}` })
  const first = { stage: 'submitted' as const, version: 5, history: [work(2)] }
  const second = { stage: 'submitted' as const, version: 7, revisionsUsed: 1, history: [work(2), work(4)] }
  const arrive = (over: Partial<Collab>) => {
    server.state = { ...server.state, collabs: [collab('c1', over)] }
    fireEvent(window, new Event('focus'))
  }
  it('does not approve a new submission nobody has looked at', async () => {
    const { user } = thread(cafe, first)
    await user.click(await screen.findByRole('button', { name: 'Approve work' }))
    const dialog = await screen.findByRole('dialog', { name: 'Approve the work?' })
    arrive(second)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/changed while this was open/)
    const yes = within(dialog).getByRole('button', { name: 'Yes, approve' })
    expect(yes).toBeDisabled()
    await user.click(yes)
    expect(sent()).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(await screen.findByRole('link', { name: /cut-4/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Approve work' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, approve' }))
    await waitFor(() => expect(sent()).toEqual([{ action: 'complete', version: 7 }]))
  })
  it('names the version that was on screen when this tab has not caught up', async () => {
    const { user } = thread(cafe, first)
    server.on<Decision>(events, body => {
      server.state = { ...server.state, collabs: [collab('c1', second)] }
      return body.version === 7 ? {} : fail(409, 'STALE', 'This changed. Reload first.')
    })
    await user.click(await screen.findByRole('button', { name: 'Approve work' }))
    await user.click(await screen.findByRole('button', { name: 'Yes, approve' }))
    expect(await screen.findByText('This changed. Reload first.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent()).toEqual([{ action: 'complete', version: 5 }])
    expect(await screen.findByRole('button', { name: 'Approve work' })).toBeInTheDocument()
  })
  const others = [
    ['Decline', 'Decline offer', cafe, {}],
    ['Withdraw', 'Withdraw offer', mira, {}],
    ['Agree to cancel', 'Yes, cancel', cafe, { stage: 'active', cancelBy: 'mira' }],
    ['I received the perk', 'Yes, I have it', mira, { stage: 'completed' }],
    ['I received the payment', 'Yes, I have it', mira, { stage: 'completed' }],
  ] as const
  it.each(others)('asks for another look before “%s”', async (open, confirm, me, over) => {
    const { user } = thread(me, over)
    await user.click(await screen.findByRole('button', { name: open }))
    const dialog = await screen.findByRole('dialog')
    arrive({ ...over, version: 2 })
    await within(dialog).findByRole('alert')
    await user.click(within(dialog).getByRole('button', { name: confirm }))
    expect(sent()).toEqual([])
  })
  it.each([
    ['Ask for changes', 'What should change?', 'Send notes', cafe, first],
    ['Ask to cancel', 'Why do you need to stop?', 'Send request', mira, { stage: 'active' as const, version: 5 }],
    ['Share the work', 'Link to the work', 'Send work', mira, { stage: 'active' as const, version: 5 }],
  ])('keeps the draft in “%s” without sending it', async (open, label, confirm, me, over) => {
    const { user } = thread(me, over)
    await user.click(await screen.findByRole('button', { name: open }))
    const field = await screen.findByLabelText(label)
    await user.type(field, 'https://a.test/x')
    arrive({ ...over, version: 7 })
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(/still here if you want to copy it/)
    expect(field).toHaveValue('https://a.test/x')
    expect(screen.getByRole('button', { name: confirm })).toBeDisabled()
    fireEvent.submit(field.closest('form')!)
    expect(sent()).toEqual([])
  })
})
