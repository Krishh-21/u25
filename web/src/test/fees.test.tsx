// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Collab, PaymentRecord, PaymentState, Snapshot } from '../../../shared/contracts.ts'
import type * as Checkout from '../lib/checkout.ts'
import { holdsAccount, hostedCheckout, leaveFor, paymentOpen } from '../lib/checkout.ts'
import { cafe, collab, fail, gift, mira, open, released, server, site, snapshot, tara, terms } from './kit.test.util.tsx'

// jsdom can’t navigate, so only the final hop to the provider is replaced.
vi.mock('../lib/checkout.ts', async original => ({ ...await original<typeof Checkout>(), leaveFor: vi.fn() }))
beforeEach(() => { vi.mocked(leaveFor).mockClear() })

const maker = { ...mira, demo: false }
const payer = { ...cafe, demo: false }
const link = 'https://rzp.io/i/abc123'
const at = '2026-12-20T06:00:00.000Z'
const payment = (status: PaymentState, over: Partial<PaymentRecord> = {}): Pick<Collab, 'payment'> =>
  ({ payment: { status, reference: 'FF-PAY-9', updatedAt: at, ...over } })
const done = (over: Partial<Collab> = {}) => collab('c1', {
  stage: 'completed', version: 6,
  history: [
    { action: 'propose', actorId: 'mira', at: '2026-12-10T10:00:00Z', text: 'Hi', terms: over.terms ?? terms },
    { action: 'accept', actorId: 'cafe', at: '2026-12-11T10:00:00Z' },
  ],
  ...over,
})
const show = (c: Collab, state: Partial<Snapshot> = {}) => open('/inbox/c1', released({ me: payer, profiles: [maker], collabs: [c], ...state }))
const panel = async () => within(await screen.findByRole('region', { name: 'Fee payment' }))

describe('which addresses may open', () => {
  it.each([link, 'https://rzp.it/x', 'https://razorpay.com/pl/x', 'https://www.razorpay.com/x?y=1'])('allows %s', url => {
    expect(hostedCheckout(url)).toBe(url)
  })
  it.each([
    'http://rzp.io/i/abc', 'https://rzp.io.evil.example/x', 'https://evil.example/rzp.io', 'https://user:pass@rzp.io/x', 'https://rzp.io:8443/x',
    'https://api.razorpay.com/x', 'javascript:alert(1)', '//rzp.io/x', '', undefined,
  ])('refuses %s', url => { expect(hostedCheckout(url)).toBeUndefined() })
  it('treats only a finished payment as closed', () => {
    const states: PaymentState[] = ['creating', 'open', 'processing', 'captured', 'transferred', 'refunded', 'partially_refunded', 'disputed', 'review']
    for (const status of states) expect(paymentOpen(payment(status).payment)).toBe(true)
    for (const status of ['settled', 'expired', 'cancelled'] as const) expect(paymentOpen(payment(status).payment)).toBe(false)
    expect(paymentOpen(undefined)).toBe(false)
  })
})

describe('paying a fee', () => {
  it('explains the handover, then opens the hosted page in this tab', async () => {
    const { user, at: where } = show(done({ canCheckout: true }))
    await user.click((await panel()).getByRole('button', { name: 'Pay ₹8,000' }))
    const dialog = screen.getByRole('dialog', { name: 'Pay Mira ₹8,000' })
    expect(dialog).toHaveTextContent(/Razorpay/)
    expect(dialog).toHaveTextContent(/doesn’t guarantee/)
    expect(dialog).not.toHaveTextContent(/Test mode/)
    server.on('POST collabs/c1/checkout', () => ({ url: link }))
    await user.click(within(dialog).getByRole('button', { name: 'Continue to Razorpay' }))
    await waitFor(() => expect(leaveFor).toHaveBeenCalledExactlyOnceWith(link))
    expect(server.sent('POST collabs/c1/checkout')).toEqual([{ version: 6 }])
    expect(where()).toBe('/inbox/c1')
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state])).not.toContain('rzp.io')
    expect(document.body.innerHTML).not.toContain(link)
  })
  it('stops at an address it does not recognise', async () => {
    const { user } = show(done({ canCheckout: true }))
    await user.click((await panel()).getByRole('button', { name: 'Pay ₹8,000' }))
    server.on('POST collabs/c1/checkout', () => ({ url: 'https://rzp.io.evil.example/x' }))
    await user.click(screen.getByRole('button', { name: 'Continue to Razorpay' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/isn’t one we recognise/)
    expect(leaveFor).not.toHaveBeenCalled()
  })
  it('shows a refusal and never leaves', async () => {
    const { user } = show(done({ canCheckout: true }))
    await user.click((await panel()).getByRole('button', { name: 'Pay ₹8,000' }))
    server.on('POST collabs/c1/checkout', () => fail(503, 'PROVIDER', 'The payment provider is not answering.'))
    await user.click(screen.getByRole('button', { name: 'Continue to Razorpay' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The payment provider is not answering.')
    expect(leaveFor).not.toHaveBeenCalled()
  })
  it('does not send the next person to someone else’s checkout', async () => {
    const { user } = show(done({ canCheckout: true }))
    let release = () => {}
    server.on('POST collabs/c1/checkout', () => new Promise(resolve => { release = () => resolve({ url: link }) }))
    await user.click((await panel()).getByRole('button', { name: 'Pay ₹8,000' }))
    await user.click(screen.getByRole('button', { name: 'Continue to Razorpay' }))
    server.state = snapshot(released({ me: { ...tara, demo: false } }))
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    release()
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(leaveFor).not.toHaveBeenCalled()
  })
  it('marks test payments at every step', async () => {
    const { user } = show(done({ canCheckout: true, ...payment('open') }), { site: { ...site, payments: 'test' } })
    const box = await panel()
    expect(box.getByText(/Test mode/)).toBeInTheDocument()
    await user.click(box.getByRole('button', { name: 'Resume test payment' }))
    expect(screen.getByRole('dialog', { name: 'Test payment of ₹8,000 to Mira' })).toHaveTextContent(/No real money/)
    expect(within(screen.getByRole('region', { name: 'Fee record' })).getByText(/Test mode/)).toBeInTheDocument()
  })
  it('is offered only to the payer, and only when the service says so', async () => {
    const cases: [Collab, Partial<Snapshot>][] = [
      [done(), {}],
      [done(payment('open')), {}],
      [done({ canCheckout: false }), {}],
      [done({ canCheckout: true }), { me: maker, profiles: [payer] }],
    ]
    for (const [c, state] of cases) {
      const view = show(c, state)
      await screen.findByRole('region', { name: 'Where things stand' })
      expect(screen.queryByRole('button', { name: /^(Pay|Resume|Make a test)/ })).toBeNull()
      view.unmount()
    }
  })
  it('falls back to the agreed arrangement in plain words', async () => {
    show(done())
    expect((await panel()).getByText(/Pay Mira the way you agreed/)).toBeInTheDocument()
    expect((await panel()).getByText('Within 7 days of approval')).toBeInTheDocument()
  })
})

describe('following a payment', () => {
  const words: [PaymentState, string][] = [
    ['creating', 'Setting up'], ['open', 'Waiting for payment'], ['processing', 'Processing'], ['captured', 'Taken by Razorpay'],
    ['transferred', 'Sent to the linked account'], ['settled', 'Settled by Razorpay'], ['expired', 'Payment page expired'], ['cancelled', 'Payment cancelled'],
    ['refunded', 'Refunded'], ['partially_refunded', 'Partly refunded'], ['disputed', 'In dispute'], ['review', 'Needs a person to check'],
  ]
  it.each(words)('names %s for both sides', async (status, name) => {
    for (const [me, them] of [[payer, maker], [maker, payer]]) {
      const view = show(done(payment(status)), { me, profiles: [them] })
      const box = await panel()
      expect(box.getByText(name)).toBeInTheDocument()
      expect(box.getByText('FF-PAY-9')).toBeInTheDocument()
      expect(box.getByText(/20 Dec 2026, 11:30 IST/)).toBeInTheDocument()
      expect(box.getByRole('button', { name: 'Check payment status' })).toBeInTheDocument()
      view.unmount()
    }
  })
  it('checks with the provider on request', async () => {
    const { user } = show(done(payment('processing')), { me: maker, profiles: [payer] })
    server.on('POST collabs/c1/payment/refresh', () => fail(502, 'PROVIDER', 'No answer yet.'))
    await user.click((await panel()).getByRole('button', { name: 'Check payment status' }))
    expect(await screen.findByText('No answer yet.')).toBeInTheDocument()
    server.on('POST collabs/c1/payment/refresh', () => ({ collabs: [done(payment('transferred'))] }))
    await user.click((await panel()).getByRole('button', { name: 'Check payment status' }))
    expect(await (await panel()).findByText('Sent to the linked account')).toBeInTheDocument()
  })
  it.each(['disputed', 'review', 'refunded'] as const)('sends a %s payment to support', async status => {
    show(done(payment(status)))
    expect((await panel()).getByRole('link', { name: 'Contact payment support' })).toHaveAttribute('href', '/support?topic=payment')
  })
  it('lets only the maker confirm, and not while a payment is unresolved', async () => {
    const waiting = show(done(payment('captured')), { me: maker, profiles: [payer] })
    expect((await panel()).getByText(/confirm the money once this payment is settled/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'I received the payment' })).toBeNull()
    expect(screen.getByRole('button', { name: 'I received the perk' })).toBeInTheDocument()
    waiting.unmount()
    for (const status of ['settled', 'expired', 'cancelled'] as const) {
      const view = show(done(payment(status)), { me: maker, profiles: [payer] })
      expect(await screen.findByRole('button', { name: 'I received the payment' })).toBeInTheDocument()
      view.unmount()
    }
    show(done(payment('settled')))
    await panel()
    expect(screen.queryByRole('button', { name: 'I received the payment' })).toBeNull()
  })
  it('keeps a test payment marked after hosted payment is switched off, and pauses checks', async () => {
    const record: Collab['payment'] = { mode: 'test', status: 'open', reference: 'FF-T', updatedAt: at }
    const off = show(done({ payment: record }), { site: { ...site, payments: 'off' } })
    let box = await panel()
    expect(box.getByText(/Test mode/)).toBeInTheDocument()
    expect(box.getByRole('button', { name: 'Check payment status' })).toBeDisabled()
    expect(box.getByText(/Hosted payment is off now/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Fee record' })).getByText(/Test mode/)).toBeInTheDocument()
    off.unmount()
    show(done({ blocked: true, payment: { ...record!, mode: 'live' } }), { site: { ...site, payments: 'test' } })
    box = await panel()
    expect(box.queryByText(/Test mode/)).toBeNull()
    expect(box.getByRole('button', { name: 'Check payment status' })).toBeDisabled()
    expect(box.getByText(/Contact is paused/)).toBeInTheDocument()
    expect(box.getByRole('link', { name: 'Contact payment support' })).toBeInTheDocument()
  })
  it('starts a first test payment under its own name', async () => {
    show(done({ canCheckout: true }), { site: { ...site, payments: 'test' } })
    expect((await panel()).getByRole('button', { name: 'Make a test payment of ₹8,000' })).toBeInTheDocument()
  })
  it('ignores what a return address claims and cleans it', async () => {
    const c = done(payment('open'))
    const { at: where } = open('/inbox/c1?razorpay_payment_link_status=paid&razorpay_signature=secret', released({ me: payer, profiles: [maker], collabs: [c] }))
    expect((await panel()).getByText('Waiting for payment')).toBeInTheDocument()
    expect(where()).toBe('/inbox/c1')
  })
  it('does not carry payment details through login', async () => {
    const { at: where } = open('/inbox/c1?razorpay_signature=secret&view=all', { site, demoEnabled: false })
    await waitFor(() => expect(where()).toBe('/login?next=%2Finbox%2Fc1%3Fview%3Dall'))
  })
})

describe('a final outcome confirmed by support', () => {
  const finals = [
    ['disputed', 'Disputed, now final', /dispute is final and was decided for the payer/],
    ['partially_refunded', 'Partly refunded', /partial refund is final/],
  ] as const
  it('unlocks closure only for finished work and only while the service says so', () => {
    for (const [status] of finals) {
      expect(holdsAccount(done(payment(status)))).toBe(true)
      expect(holdsAccount(done(payment(status, { resolved: false })))).toBe(true)
      expect(holdsAccount(done(payment(status, { resolved: true })))).toBe(false)
      for (const stage of ['active', 'submitted'] as const) expect(holdsAccount(done({ stage, ...payment(status, { resolved: true }) }))).toBe(true)
      // Closing an account and confirming the money are separate questions.
      expect(paymentOpen(payment(status, { resolved: true }).payment)).toBe(true)
    }
    for (const status of ['captured', 'review'] as const) expect(holdsAccount(done(payment(status, { resolved: true })))).toBe(true)
  })
  it.each(finals)('explains a final %s payment to both sides and in the record', async (status, name, decision) => {
    for (const [me, them] of [[payer, maker], [maker, payer]]) {
      const view = show(done(payment(status, { resolved: true, refundedFee: 2500.5, mode: 'test' })), { me, profiles: [them] })
      const box = await panel()
      expect(box.getByText(name)).toBeInTheDocument()
      expect(box.getByRole('status')).toHaveTextContent(decision)
      expect(box.getByText('Confirmed refund').parentElement).toHaveTextContent('₹2,500.50')
      expect(box.getByText(/No real money moves/)).toBeInTheDocument()
      expect(box.queryByText(/looking into it/)).toBeNull()
      expect(box.queryByText(/confirm the money once/)).toBeNull()
      expect(screen.queryByRole('button', { name: 'I received the payment' })).toBeNull()
      expect(screen.queryByText(/payment (and the perk are|is) waiting for/)).toBeNull()
      const record = within(screen.getByRole('region', { name: 'Fee record' }))
      const row = (term: string) => record.getByText(term, { selector: 'dt' }).parentElement!
      expect(row('Provider status')).toHaveTextContent(name)
      expect(row('Confirmed refund')).toHaveTextContent('₹2,500.50')
      expect(row('Final decision')).toHaveTextContent(decision)
      expect(row('Fee received')).toHaveTextContent('Not confirmed by Mira Rao')
      expect(record.getByText(/“Final decision” is what support confirmed/)).toBeInTheDocument()
      expect(record.getByText(/No real money moved/)).toBeInTheDocument()
      view.unmount()
    }
  })
  it('keeps an undecided case open, and shows no refund that was not confirmed', async () => {
    show(done(payment('disputed', { refundedFee: 0 })), { me: maker, profiles: [payer] })
    const box = await panel()
    expect(box.getByText('In dispute')).toBeInTheDocument()
    expect(box.getByText(/confirm the money once this payment is settled/)).toBeInTheDocument()
    for (const words of ['Confirmed refund', 'Final decision']) expect(screen.queryByText(words)).toBeNull()
  })
  it('returns to an open case when the service withdraws the decision', async () => {
    show(done(payment('partially_refunded', { resolved: true, refundedFee: 1000 })))
    expect((await panel()).getByRole('status')).toHaveTextContent(/is final/)
    server.state = { ...server.state, collabs: [done(payment('partially_refunded', { refundedFee: 2000 }))] }
    fireEvent(window, new Event('focus'))
    await waitFor(async () => expect((await panel()).getByRole('status')).not.toHaveTextContent(/is final/))
    expect((await panel()).getByText('₹2,000')).toBeInTheDocument()
  })
})

describe('avoiding a second payment', () => {
  it.each(['creating', 'open', 'processing'] as const)('warns against paying another way while a payment is %s', async status => {
    show(done(payment(status)))
    expect((await panel()).getByRole('status')).toHaveTextContent(/Don’t pay (again or )?another way/)
  })
  it('warns before leaving for the payment page', async () => {
    const { user } = show(done({ canCheckout: true }))
    await user.click((await panel()).getByRole('button', { name: 'Pay ₹8,000' }))
    expect(screen.getByRole('dialog')).toHaveTextContent(/don’t pay another way unless this project shows it as expired or cancelled/)
  })
})

describe('the record', () => {
  it('separates fee, perk, acknowledgements and provider status', async () => {
    const { user } = show(done({ ...payment('settled'), perkReceived: true }))
    const record = within(await screen.findByRole('region', { name: 'Fee record' }))
    const row = (name: string) => record.getByText(name, { selector: 'dt' }).parentElement!
    expect(row('Made by')).toHaveTextContent('Mira Rao')
    expect(row('Payer')).toHaveTextContent('Loop Cafe')
    expect(record.queryByText('Paid by')).toBeNull()
    expect(row('Agreed')).toHaveTextContent('11 Dec 2026')
    expect(row('Agreed fee')).toHaveTextContent('₹8,000')
    expect(row('Agreed perk')).toHaveTextContent('Tasting for two')
    expect(row('Fee received')).toHaveTextContent('Not confirmed by Mira Rao')
    expect(row('Perk received')).toHaveTextContent('Confirmed by Mira Rao')
    expect(row('Provider status')).toHaveTextContent('Settled by Razorpay')
    expect(row('Provider reference')).toHaveTextContent('FF-PAY-9')
    expect(record.getByText(/isn’t a tax invoice/)).toBeInTheDocument()
    const print = vi.fn()
    vi.stubGlobal('print', print)
    await user.click(record.getByRole('button', { name: 'Print this record' }))
    expect(print).toHaveBeenCalledOnce()
  })
  it.each([
    ['gift', gift, 'Gift recipient', 'Gift from'],
    ['perks', { ...terms, mode: 'perks' as const, fee: 0, payment: '' }, 'Made by', 'Perk provided by'],
    ['unpaid', { ...terms, mode: 'unpaid' as const, fee: 0, payment: '', perk: '' }, 'Work by', 'Work for'],
  ] as const)('prints a %s project without suggesting that money changed hands', async (mode, agreed, makerIs, otherIs) => {
    const { user } = show(done({ terms: agreed }))
    const region = await screen.findByRole('region', { name: 'Project record' })
    expect(screen.queryByRole('region', { name: 'Fee record' })).toBeNull()
    const row = (term: string) => within(region).getByText(term, { selector: 'dt' }).parentElement!
    expect(row(makerIs)).toHaveTextContent('Mira Rao')
    expect(row(otherIs)).toHaveTextContent('Loop Cafe')
    expect(region).not.toHaveTextContent(/Paid by|Payer|Razorpay|money|fee/i)
    if (mode !== 'perks') expect(region).not.toHaveTextContent('Made by')
    if (mode === 'unpaid') expect(region).not.toHaveTextContent(/received/i)
    else expect(row(mode === 'gift' ? 'Gift received' : 'Perk received')).toHaveTextContent('Not confirmed by Mira Rao')
    const print = vi.fn()
    vi.stubGlobal('print', print)
    await user.click(within(region).getByRole('button', { name: 'Print this record' }))
    expect(print).toHaveBeenCalledOnce()
  })
  it('leaves out what was never agreed, and appears only after acceptance', async () => {
    const perks = show(done({ terms: { ...terms, mode: 'perks', fee: 0, payment: '' } }))
    const record = within(await screen.findByRole('region', { name: 'Project record' }))
    expect(record.queryByText('Agreed fee')).toBeNull()
    expect(record.getByText('Agreed perk')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Fee payment' })).toBeNull()
    perks.unmount()
    const early = show(collab('c1'))
    await screen.findByRole('region', { name: 'Where things stand' })
    expect(screen.queryByRole('region', { name: /record$/ })).toBeNull()
    early.unmount()
    open('/inbox/c1', { me: payer, profiles: [maker], collabs: [done()] })
    await screen.findByRole('region', { name: 'Where things stand' })
    expect(screen.queryByRole('region', { name: /record$/ })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Fee payment' })).toBeNull()
  })
  it.each(['paid', 'mixed'] as const)('stays a fee record for a %s project', async mode => {
    show(done({ terms: { ...terms, mode } }))
    expect(await screen.findByRole('region', { name: 'Fee record' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Project record' })).toBeNull()
  })
})

describe('a fee that went back to the payer', () => {
  const over = [
    ['fully refunded', payment('refunded', { refundedFee: 8000 }), 'Refunded'],
    ['finally part-refunded', payment('partially_refunded', { resolved: true, refundedFee: 2500 }), 'Partly refunded'],
    ['lost to a dispute', payment('disputed', { resolved: true }), 'Disputed, now final'],
  ] as const
  const sides = [['maker', maker, payer], ['payer', payer, maker]] as const
  const cases = over.flatMap(([what, paid, name]) => sides.map(([side, me, them]) => ({ what, paid, name, side, me, them })))
  const paidTerms = { ...terms, mode: 'paid' as const, perk: '' }
  const askedForMoney = /payment (is|and the perk are) waiting|payment not confirmed|confirm the money|Confirm what you’ve received/i

  it.each(cases)('$what asks the $side for nothing more on a paid project', async ({ paid, name, me, them }) => {
    const thread = show(done({ ...paid, terms: paidTerms }), { me, profiles: [them] })
    const standing = await screen.findByRole('region', { name: 'Where things stand' })
    expect(within(standing).getByRole('heading', { name: 'Done' })).toBeInTheDocument()
    expect(thread.container).not.toHaveTextContent(askedForMoney)
    expect(screen.queryByRole('button', { name: /^I received/ })).toBeNull()
    // What happened to the money stays on show.
    expect((await panel()).getByText(name)).toBeInTheDocument()
    const record = within(screen.getByRole('region', { name: 'Fee record' }))
    expect(record.getByText('Agreed fee').parentElement).toHaveTextContent('₹8,000')
    expect(record.getByText('Fee received').parentElement).toHaveTextContent('Not confirmed by Mira Rao')
    expect(record.getByText('Provider status').parentElement).toHaveTextContent(name)
    thread.unmount()
    open('/workspace', released({ me, profiles: [them], collabs: [done({ ...paid, terms: paidTerms })] }))
    await screen.findByRole('region', { name: 'Your move' })
    expect(screen.queryByRole('region', { name: 'Not confirmed yet' })).toBeNull()
  })
  it.each(cases)('$what leaves only the perk open for the $side of a mixed project', async ({ paid, side, me, them }) => {
    const thread = show(done(paid), { me, profiles: [them] })
    const standing = await screen.findByRole('region', { name: 'Where things stand' })
    expect(within(standing).getByRole('heading', { name: 'Done, perk not confirmed' })).toBeInTheDocument()
    expect(standing).toHaveTextContent(side === 'maker' ? 'Confirm the perk once you have it' : 'The perk is waiting for Mira to confirm.')
    expect(thread.container).not.toHaveTextContent(askedForMoney)
    expect(screen.queryByRole('button', { name: 'I received the payment' })).toBeNull()
    expect(screen.queryAllByRole('button', { name: 'I received the perk' })).toHaveLength(side === 'maker' ? 1 : 0)
    thread.unmount()
    const workspace = open('/workspace', released({ me, profiles: [them], collabs: [done(paid)] }))
    const owed = await screen.findByRole('region', { name: 'Not confirmed yet' })
    expect(within(owed).getByText('The perk')).toBeInTheDocument()
    expect(owed).not.toHaveTextContent('₹')
    workspace.unmount()
    open('/workspace', released({ me, profiles: [them], collabs: [done({ ...paid, perkReceived: true })] }))
    await screen.findByRole('region', { name: 'Your move' })
    expect(screen.queryByRole('region', { name: 'Not confirmed yet' })).toBeNull()
  })
  it.each(sides)('still counts the fee for the %s while the outcome can change', async (_, me, them) => {
    for (const status of ['partially_refunded', 'disputed', 'cancelled', 'expired', 'settled'] as const) {
      const view = open('/workspace', released({ me, profiles: [them], collabs: [done(payment(status))] }))
      expect(await screen.findByRole('region', { name: 'Not confirmed yet' })).toHaveTextContent('₹8,000')
      view.unmount()
    }
  })
})

it('describes money truthfully across the workspace once hosted payment exists', async () => {
  const view = open('/workspace', released({ me: payer, profiles: [maker], collabs: [done()] }))
  await screen.findByRole('region', { name: 'Not confirmed yet' })
  expect(view.container).not.toHaveTextContent(/outside Featfolk/)
  expect(view.container).toHaveTextContent(/doesn’t hold or guarantee/)
  view.unmount()
  const offer = open('/propose/mira', released({ me: payer, profiles: [maker] }))
  expect(await screen.findByLabelText('Fee')).toHaveAccessibleDescription(/Featfolk doesn’t hold it/)
  expect(offer.container).not.toHaveTextContent(/outside Featfolk/)
})
