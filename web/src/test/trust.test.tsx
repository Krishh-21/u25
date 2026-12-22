// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AccountExport, PaymentState, ProfileCheck, Snapshot, SupportCase } from '../../../shared/contracts.ts'
import { cafe, collab, fail, mira, open, released, server, site, snapshot, tara } from './kit.test.util.tsx'

const guest = (over: Partial<Snapshot> = {}): Partial<Snapshot> => ({ site, demoEnabled: false, ...over })
const member = { ...mira, demo: false, links: ['https://portfolio.example/mira', 'https://video.example/mira'] }
const other = { ...tara, demo: false }
const proof = 'featfolk-check-7F3A91'
const check = (over: Partial<ProfileCheck> = {}): ProfileCheck =>
  ({ id: 'check1', status: 'pending', url: member.links[0], proof, createdAt: '2026-12-20T06:00:00.000Z', ...over })
const stored = () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state])
const section = async (name: string) => within((await screen.findByRole('heading', { level: 2, name })).closest('section')!)

describe('profile checks', () => {
  it('asks for a check of one saved link, then shows the private proof', async () => {
    const { user } = open('/settings', released({ me: member }))
    const box = await section('Profile check')
    expect(box.getByText(/isn’t a check of government ID/)).toBeInTheDocument()
    await user.selectOptions(box.getByLabelText('Link to check'), member.links[1])
    server.on('POST me/check', () => fail(409, 'CHECK', 'A check is already open.'))
    await user.click(box.getByRole('button', { name: 'Request a check' }))
    expect(await box.findByRole('alert')).toHaveTextContent('A check is already open.')
    server.on('POST me/check', () => ({ check: check({ url: member.links[1] }) }))
    await user.click(box.getByRole('button', { name: 'Request a check' }))
    expect(await box.findByText(proof)).toBeInTheDocument()
    expect(server.sent('POST me/check').at(-1)).toEqual({ url: member.links[1] })
    expect(box.getByText('Waiting for review')).toBeInTheDocument()
    expect(box.getByRole('link', { name: /video\.example/ })).toHaveAttribute('href', member.links[1])
    expect(stored()).not.toContain(proof)
    await user.click(box.getByRole('button', { name: 'Copy proof' }))
    expect(await box.findByText('Copied')).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe(proof)
  })
  it('says how to copy the proof by hand', async () => {
    const { user } = open('/settings', released({ me: member, check: check() }))
    const box = await section('Profile check')
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('blocked'))
    await user.click(box.getByRole('button', { name: 'Copy proof' }))
    expect(await box.findByText(/copy it yourself/)).toBeInTheDocument()
  })
  it('cancels a waiting request', async () => {
    const { user } = open('/settings', released({ me: member, check: check() }))
    server.on('DELETE me/check', () => ({ check: undefined }))
    const box = await section('Profile check')
    await user.click(box.getByRole('button', { name: 'Cancel request' }))
    expect(await box.findByRole('button', { name: 'Request a check' })).toBeInTheDocument()
    expect(box.queryByText(proof)).toBeNull()
  })
  it.each([
    ['declined', 'Not approved'], ['revoked', 'No longer valid'],
  ] as const)('explains a %s check and lets them try again', async (status, words) => {
    open('/settings', released({ me: member, check: check({ status, note: 'The proof was missing.', decidedAt: '2026-12-21T06:00:00.000Z' }) }))
    const box = await section('Profile check')
    expect(box.getByText(words)).toBeInTheDocument()
    expect(box.getByText('The proof was missing.')).toBeInTheDocument()
    expect(box.getByRole('button', { name: 'Request a check' })).toBeInTheDocument()
    expect(box.queryByText(proof)).toBeNull()
  })
  it('shows an approved check with what would end it', async () => {
    open('/settings', released({ me: { ...member, checked: true }, check: check({ status: 'approved', proof: undefined, decidedAt: '2026-12-21T06:00:00.000Z' }) }))
    const box = await section('Profile check')
    expect(box.getByText('Name and link checked')).toBeInTheDocument()
    expect(box.getByText(/21 Dec 2026/)).toBeInTheDocument()
    expect(box.getByText(/ends the check/)).toBeInTheDocument()
    expect(box.queryByRole('button', { name: 'Request a check' })).toBeNull()
  })
  it('needs a public profile and an HTTPS link', async () => {
    const hidden = open('/settings', released({ me: { ...member, published: false } }))
    expect((await section('Profile check')).getByRole('link', { name: 'Publish your profile first' })).toBeInTheDocument()
    hidden.unmount()
    open('/settings', released({ me: { ...member, links: ['http://plain.example'] } }))
    expect((await section('Profile check')).getByRole('link', { name: 'Add a link to your profile first' })).toBeInTheDocument()
  })
  it('warns in the editor before an edit that would end the check', async () => {
    const { user } = open('/workspace/profile', released({ me: { ...member, checked: true }, check: check({ status: 'approved' }) }))
    await user.type(await screen.findByLabelText('Headline'), '!')
    expect(screen.queryByText(/will end your profile check/)).toBeNull()
    await user.type(screen.getByLabelText('Name'), ' Jr')
    expect(screen.getByText(/will end your profile check/)).toBeInTheDocument()
  })
  it('says exactly what the public badge means', async () => {
    const { user } = open('/p/tara', guest({ profiles: [{ ...other, checked: true }] }))
    await user.click(await screen.findByText('Name and link checked'))
    const meaning = screen.getByText(/Example Operator checked this displayed name/)
    expect(meaning).toHaveTextContent(/control of a public link/)
    expect(meaning).toHaveTextContent(/isn’t a check of government ID, an endorsement or a promise about payment/)
    expect(document.body).not.toHaveTextContent(/verified/i)
  })
  it('leaves everyone else unmarked', async () => {
    const one = open('/p/tara', guest({ profiles: [other] }))
    await screen.findByRole('heading', { level: 1, name: 'Tara Rao' })
    expect(screen.queryByText('Name and link checked')).toBeNull()
    one.unmount()
    open('/creators', guest({ profiles: [{ ...other, checked: true }, { ...member, checked: false }] }))
    expect(await screen.findAllByText('Name and link checked')).toHaveLength(1)
  })
})

describe('payout status', () => {
  it.each([[true, /payment account is linked/i], [false, /No payment account linked/i]])('linked: %s', async (payoutLinked, words) => {
    open('/settings', released({ me: member, payoutLinked }))
    const box = await section('Payouts')
    expect(box.getByText(words)).toBeInTheDocument()
    expect(box.getByRole('link', { name: /payment support/i })).toHaveAttribute('href', '/support?topic=payment')
  })
  it('explains direct payment when hosted checkout is off, and is not shown to brands', async () => {
    const off = open('/settings', released({ me: member, site: { ...site, payments: 'off' } }))
    expect((await section('Payouts')).getByText(/pay you directly/)).toBeInTheDocument()
    off.unmount()
    open('/settings', released({ me: { ...cafe, demo: false } }))
    await screen.findByRole('heading', { name: 'Settings' })
    expect(screen.queryByRole('heading', { name: 'Payouts' })).toBeNull()
  })
})

describe('reporting', () => {
  it('gives a reference to keep, once', async () => {
    const { user } = open('/p/tara', released({ me: member, profiles: [other] }))
    server.on('POST reports', () => ({ reportReference: 'RPT-20A9' }))
    await user.click(await screen.findByRole('button', { name: 'More options' }))
    await user.click(screen.getByRole('button', { name: 'Report' }))
    const dialog = await screen.findByRole('dialog', { name: 'Report Tara Rao' })
    expect(dialog).toHaveTextContent(/Example Operator/)
    expect(dialog).not.toHaveTextContent(/no review team/)
    await user.type(within(dialog).getByLabelText('What happened?'), 'Asked me for a deposit')
    await user.click(within(dialog).getByRole('button', { name: 'Send report' }))
    const sent = await screen.findByRole('dialog', { name: 'Report sent' })
    expect(within(sent).getByRole('group', { name: 'Report reference' })).toHaveTextContent('RPT-20A9')
    await waitFor(() => expect(within(sent).getByRole('group', { name: 'Report reference' })).toHaveFocus())
    expect(stored()).not.toContain('RPT-20A9')
    await user.click(within(sent).getByRole('button', { name: 'Copy reference' }))
    expect(await within(sent).findByText('Copied')).toBeInTheDocument()
    await user.click(within(sent).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'More options' }))
    await user.click(screen.getByRole('button', { name: 'Report' }))
    expect(screen.getByLabelText('What happened?')).toHaveValue('')
    expect(document.body).not.toHaveTextContent('RPT-20A9')
  })
})

describe('work that is frozen by a block', () => {
  for (const stage of ['active', 'submitted'] as const) {
    it(`can be reported from the ${stage} project itself`, async () => {
      const { user } = open('/inbox/c1', released({ me: member, profiles: [cafe], blocked: ['cafe'], collabs: [collab('c1', { stage, blocked: true })] }))
      const box = within(await screen.findByRole('region', { name: 'Where things stand' }))
      expect(box.getByText(/Example Operator can review it and close it/)).toBeInTheDocument()
      server.on('POST reports', () => ({ reportReference: 'RPT-7' }))
      await user.click(box.getByRole('button', { name: 'Report this project' }))
      await user.type(await screen.findByLabelText('What happened?'), 'They stopped answering')
      await user.click(screen.getByRole('button', { name: 'Send report' }))
      expect(await screen.findByRole('group', { name: 'Report reference' })).toHaveTextContent('RPT-7')
      expect(server.sent('POST reports')).toEqual([{ profileId: 'cafe', reason: 'They stopped answering', collabId: 'c1' }])
      expect(screen.getByRole('button', { name: 'More options' })).toBeInTheDocument()
    })
  }
  it('is not prompted for on finished work or a local copy', async () => {
    const done = open('/inbox/c1', released({ me: member, collabs: [collab('c1', { stage: 'completed', blocked: true })] }))
    await screen.findByRole('region', { name: 'Where things stand' })
    expect(screen.queryByRole('button', { name: 'Report this project' })).toBeNull()
    done.unmount()
    open('/inbox/c1', { me: member, collabs: [collab('c1', { stage: 'active', blocked: true })] })
    await screen.findByRole('region', { name: 'Where things stand' })
    expect(screen.queryByRole('button', { name: 'Report this project' })).toBeNull()
  })
  it('ends in neutral words, blocked or not', async () => {
    for (const blocked of [true, false]) {
      const view = open('/inbox/c1', released({ me: member, collabs: [collab('c1', { stage: 'cancelled', closedByOperator: true, blocked })] }))
      expect(await screen.findByRole('heading', { name: 'Closed by support after review' })).toBeInTheDocument()
      expect(view.container).not.toHaveTextContent(/both agreed|Cancelled together/)
      view.unmount()
    }
  })
})

describe('support', () => {
  const answered: SupportCase = {
    id: 'SUP-1', topic: 'privacy', message: 'Please correct my city.', createdAt: '2026-12-18T06:00:00.000Z',
    answer: 'Done. Please take a look.', resolvedAt: '2026-12-19T06:00:00.000Z',
  }
  it('opens a case and shows its number, then the answer', async () => {
    const { user } = open('/support?topic=payment', released({ me: member, cases: [answered] }))
    expect(await screen.findByLabelText('Topic')).toHaveValue('payment')
    await user.click(screen.getByRole('button', { name: 'Send to support' }))
    expect(screen.getByLabelText('What do you need?')).toHaveAccessibleDescription(/at least 10/)
    server.on('POST me/support', () => fail(429, 'WAIT', 'Too many cases for now.'))
    await user.type(screen.getByLabelText('What do you need?'), 'Where is my transfer?')
    await user.click(screen.getByRole('button', { name: 'Send to support' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many cases for now.')
    expect(screen.getByLabelText('What do you need?')).toHaveValue('Where is my transfer?')
    server.on<Pick<SupportCase, 'topic' | 'message'>>('POST me/support', body => ({
      cases: [{ id: 'SUP-2', createdAt: '2026-12-22T06:00:00.000Z', ...body }, answered],
    }))
    await user.click(screen.getByRole('button', { name: 'Send to support' }))
    expect(await screen.findByText(/Case SUP-2 is open/)).toBeInTheDocument()
    expect(server.sent('POST me/support').at(-1)).toEqual({ topic: 'payment', message: 'Where is my transfer?' })
    expect(screen.getByLabelText('What do you need?')).toHaveValue('')
    const cases = within(screen.getByRole('list', { name: 'Your cases' })).getAllByRole('listitem')
    expect(cases).toHaveLength(2)
    expect(cases[0]).toHaveTextContent(/Open.*SUP-2/)
    expect(cases[1]).toHaveTextContent(/Resolved.*SUP-1/)
    expect(cases[1]).toHaveTextContent('Done. Please take a look.')
    expect(cases[1]).toHaveTextContent(/19 Dec 2026/)
  })
  it('warns against sending secrets and guards a draft', async () => {
    const { user, router, at } = open('/support', released({ me: member }))
    expect(await screen.findByText(/Never include passwords, codes, bank details or ID/)).toBeInTheDocument()
    expect(screen.getByText(/no cases yet/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText('What do you need?'), 'Half a question')
    void router.navigate('/creators')
    await user.click(within(await screen.findByRole('dialog', { name: 'Leave without sending?' })).getByRole('button', { name: 'Keep editing' }))
    expect(at()).toBe('/support')
  })
  it('gives guests the operator’s address, and local copies an honest answer', async () => {
    const out = open('/support?topic=nonsense', guest())
    expect((await screen.findAllByRole('link', { name: site.supportEmail }))[0]).toHaveAttribute('href', `mailto:${site.supportEmail}`)
    expect(screen.queryByLabelText('What do you need?')).toBeNull()
    expect(screen.getByRole('link', { name: 'Log in to open a case' })).toHaveAttribute('href', '/login?next=%2Fsupport')
    out.unmount()
    open('/support', { me: member })
    expect(await screen.findByText(/local copy has no operator/)).toBeInTheDocument()
    expect(screen.queryByLabelText('What do you need?')).toBeNull()
  })
  it('is reachable from settings and the account menu', async () => {
    const { user } = open('/settings', released({ me: member, cases: [answered, { ...answered, id: 'SUP-3', answer: undefined, resolvedAt: undefined }] }))
    const box = await section('Support')
    expect(box.getByText(/1 open/)).toBeInTheDocument()
    expect(box.getByRole('link', { name: 'Support and your cases' })).toHaveAttribute('href', '/support')
    await user.click(screen.getByRole('button', { name: 'Account' }))
    expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/support')
  })
})

describe('closing an account', () => {
  const start = async (state: Partial<Snapshot> = {}) => {
    const view = open('/settings', released({ me: member, ...state }))
    await screen.findByRole('heading', { name: 'Close account' })
    return view
  }
  it('needs the password and a clear yes, then says goodbye', async () => {
    const { user, at } = await start()
    await user.click(screen.getByRole('button', { name: 'Close account' }))
    const dialog = screen.getByRole('dialog', { name: 'Close your account?' })
    expect(dialog).toHaveTextContent(/can’t be undone/)
    expect(dialog).toHaveTextContent(/backups/)
    const confirm = within(dialog).getByRole('button', { name: 'Close account permanently' })
    await user.click(confirm)
    expect(within(dialog).getByLabelText('Your current password')).toHaveAccessibleDescription(/Add your current password/)
    expect(within(dialog).getByRole('checkbox', { name: /closing is permanent/ })).toHaveAccessibleDescription(/Tick this/)
    expect(server.sent('POST me/close')).toEqual([])
    server.on('POST me/close', () => fail(400, 'WRONG', 'That is not your current password.'))
    await user.type(within(dialog).getByLabelText('Your current password'), 'old password')
    await user.click(within(dialog).getByRole('checkbox', { name: /closing is permanent/ }))
    await user.click(confirm)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That is not your current password.')
    expect(at()).toBe('/settings')
    server.on('POST me/close', () => snapshot(guest()))
    await user.click(confirm)
    expect(await screen.findByRole('heading', { level: 1, name: 'Your account is closed' })).toBeInTheDocument()
    expect(server.sent('POST me/close').at(-1)).toEqual({ current: 'old password' })
    expect(await screen.findByRole('link', { name: 'Join' })).toBeInTheDocument()
    expect(at()).toBe('/account-closed')
  })
  it('offers a copy first, from the same dialog', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x') as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const { user } = await start()
    server.on('POST me/export', (): AccountExport => ({
      format: 'featfolk-account-v1', exportedAt: '', email: 'mira@example.test', profile: member, briefs: [], collabs: [], saved: [], blocked: [], reports: [],
    }))
    await user.click(screen.getByRole('button', { name: 'Close account' }))
    const dialog = screen.getByRole('dialog', { name: 'Close your account?' })
    await user.click(within(dialog).getByRole('button', { name: 'Download a copy first' }))
    expect(within(dialog).getByLabelText('Your current password')).toHaveAccessibleDescription(/Add your current password/)
    await user.type(within(dialog).getByLabelText('Your current password'), 'old password')
    await user.click(within(dialog).getByRole('button', { name: 'Download a copy first' }))
    expect(await within(dialog).findByText('Your download has started.')).toBeInTheDocument()
    expect(click).toHaveBeenCalledOnce()
    server.on('POST me/export', () => fail(400, 'WRONG', 'That is not your current password.'))
    await user.click(within(dialog).getByRole('button', { name: 'Download a copy first' }))
    expect(await within(dialog).findByText('That is not your current password.')).toBeInTheDocument()
    click.mockRestore()
  })
  it('lists agreements and payments that have to finish first', async () => {
    const { unmount } = await start({ collabs: [collab('c1', { stage: 'active', title: 'Menu film' })] })
    expect(screen.queryByRole('button', { name: 'Close account' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Menu film' })).toHaveAttribute('href', '/inbox/c1')
    unmount()
    const held = (status: PaymentState) => collab('c2', {
      stage: 'completed', title: 'Paid film', payment: { status, reference: 'FF-1', updatedAt: '2026-12-10T10:00:00Z' },
    })
    const paid = await start({ collabs: [held('captured')] })
    expect(screen.queryByRole('button', { name: 'Close account' })).toBeNull()
    expect(screen.getByRole('list', { name: 'Unfinished' })).toHaveTextContent(/Paid film.*Payment not finished/)
    paid.unmount()
    // A fee nobody has ticked off by hand is not a reason to keep someone here.
    await start({ collabs: [held('refunded'), held('settled'), collab('c3', { stage: 'completed' }), collab('c4')] })
    expect(screen.getByRole('button', { name: 'Close account' })).toBeInTheDocument()
  })
  it('follows the service when support’s final decision is given or withdrawn', async () => {
    const final = (resolved?: boolean) => collab('c2', {
      stage: 'completed', title: 'Paid film', payment: { status: 'disputed', reference: 'FF-1', updatedAt: '2026-12-10T10:00:00Z', ...resolved && { resolved } },
    })
    const refocus = (resolved?: boolean) => {
      server.state = { ...server.state, collabs: [final(resolved)] }
      fireEvent(window, new Event('focus'))
    }
    const { user } = await start({ collabs: [final()] })
    expect(screen.getByText(/or support confirms a final outcome/)).toBeInTheDocument()
    refocus(true)
    await user.click(await screen.findByRole('button', { name: 'Close account' }))
    expect(screen.getByRole('dialog', { name: 'Close your account?' })).toHaveTextContent(/profile address is retired/)
    refocus()
    expect(await screen.findByRole('list', { name: 'Unfinished' })).toHaveTextContent(/Paid film/)
    expect(screen.queryByRole('dialog')).toBeNull()
    // Getting permission back must not reopen a question they already left.
    refocus(true)
    expect(await screen.findByRole('button', { name: 'Close account' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('is not part of the local demo', async () => {
    open('/settings', { me: member })
    await screen.findByRole('heading', { name: 'Settings' })
    for (const name of ['Close account', 'Profile check', 'Payouts', 'Support']) expect(screen.queryByRole('heading', { name })).toBeNull()
  })
  it('never tells a logged-in member that their account is gone', async () => {
    open('/account-closed', released({ me: member }))
    expect(await screen.findByRole('link', { name: 'Go to your workspace' })).toHaveAttribute('href', '/workspace')
    expect(screen.queryByText(/account is closed/)).toBeNull()
  })
})

describe('notices anyone can read', () => {
  it.each([['/terms', 'Terms'], ['/privacy', 'Privacy notice']])('%s names the operator, version and contact', async (path, name) => {
    open(path, guest())
    expect(await screen.findByRole('heading', { level: 1, name })).toBeInTheDocument()
    const main = within(screen.getByRole('main'))
    expect(main.getAllByText(/Example Operator/).length).toBeGreaterThan(0)
    expect(main.getByText(/Version 2026-12/)).toBeInTheDocument()
    expect(main.getAllByRole('link', { name: site.supportEmail })[0]).toHaveAttribute('href', `mailto:${site.supportEmail}`)
  })
  it('makes no claim of certification or guarantee', async () => {
    const { container } = open('/terms', guest())
    await screen.findByRole('heading', { name: 'Terms' })
    expect(container).toHaveTextContent(/18 or older/)
    expect(container).toHaveTextContent(/isn’t a check of government ID/)
    expect(container).toHaveTextContent(/doesn’t guarantee/)
    expect(container).not.toHaveTextContent(/certified|fully compliant|guaranteed payment/i)
  })
  it('names the checkout provider only when hosted payment is on', async () => {
    const on = open('/privacy', guest())
    await screen.findByRole('heading', { name: 'Privacy notice' })
    expect(on.container).toHaveTextContent(/Razorpay/)
    on.unmount()
    const off = open('/privacy', guest({ site: { ...site, payments: 'off' } }))
    await screen.findByRole('heading', { name: 'Privacy notice' })
    expect(off.container).not.toHaveTextContent(/Razorpay/)
  })
  it('says when support can end frozen work, and what that leaves unsettled', async () => {
    const { container } = open('/terms', guest())
    await screen.findByRole('heading', { name: 'Terms' })
    expect(container).toHaveTextContent(/Example Operator can close that project after reviewing a report/)
    expect(container).toHaveTextContent(/doesn’t move money or settle what you owe/)
    expect(container).not.toHaveTextContent(/cancelling takes both of you/)
  })
  it.each(['/terms', '/how-it-works'])('%s warns against paying twice only where hosted payment exists', async path => {
    const on = open(path, guest())
    await screen.findByRole('heading', { level: 1 })
    expect(on.container).toHaveTextContent(/pay directly only if (it|that payment) shows as expired or cancelled/)
    expect(on.container).not.toHaveTextContent(/can always/)
    on.unmount()
    const off = open(path, guest({ site: { ...site, payments: 'off' } }))
    await screen.findByRole('heading', { level: 1 })
    expect(off.container).not.toHaveTextContent(/Razorpay|expired or cancelled/)
  })
  it('explains frozen work in the guide without promising review on a local copy', async () => {
    const live = open('/how-it-works', guest())
    expect(await screen.findByText(/Example Operator can close frozen work after reviewing a report/)).toBeInTheDocument()
    live.unmount()
    const local = open('/how-it-works')
    expect(await screen.findByText(/cancelling takes both of you/)).toBeInTheDocument()
    expect(local.container).not.toHaveTextContent(/reviewing a report/)
  })
  it('names both necessary cookies and the retired address', async () => {
    const live = open('/privacy', guest())
    await screen.findByRole('heading', { name: 'Privacy notice' })
    expect(live.container).toHaveTextContent(/second necessary cookie for up to 15 minutes/)
    expect(live.container).toHaveTextContent(/never given to anyone else/)
    expect(live.container).toHaveTextContent(/without your name, email or account/)
    live.unmount()
    const local = open('/privacy')
    await screen.findByRole('heading', { name: 'Privacy notice' })
    expect(local.container).not.toHaveTextContent(/second necessary cookie/)
  })
  it.each([
    ['/terms', /never send them to support/], ['/privacy', /Never send support your password or any code/], ['/support', /Never send a password or code/],
  ])('%s never invites a password or code', async (path, words) => {
    const { container } = open(path, guest())
    await screen.findByRole('heading', { level: 1 })
    expect(container).toHaveTextContent(words)
    expect(container).not.toHaveTextContent(/unless you’ve agreed/)
  })
  it('explains itself on a local copy that has no operator', async () => {
    open('/privacy')
    expect(await screen.findByText(/local copy has no operator/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /@/ })).toBeNull()
  })
  it('puts the operator and notices in the footer and menu', async () => {
    const { user } = open('/creators', guest({ profiles: [other] }))
    const foot = within(await screen.findByRole('contentinfo'))
    expect(foot.getByText(/Run by Example Operator/)).toBeInTheDocument()
    for (const name of ['Terms', 'Privacy', 'Support']) expect(foot.getByRole('link', { name })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(within(await screen.findByRole('dialog', { name: 'Menu' })).getByRole('link', { name: 'Privacy' })).toBeInTheDocument()
  })
  it('marks a rehearsal and test payments on every page', async () => {
    const both = open('/creators', guest({ site: { ...site, rehearsal: true, payments: 'test' } }))
    const notice = await screen.findByRole('complementary', { name: 'Site notice' })
    expect(notice).toHaveTextContent(/Rehearsal site/)
    expect(notice).toHaveTextContent(/Test payments/)
    both.unmount()
    open('/creators', guest())
    await screen.findByRole('contentinfo')
    expect(screen.queryByRole('complementary', { name: 'Site notice' })).toBeNull()
  })
  it('describes checks and hosted payment accurately in the guide', async () => {
    const on = open('/how-it-works', guest())
    expect(await screen.findByText(/doesn’t hold or guarantee money/)).toBeInTheDocument()
    expect(on.container).toHaveTextContent(/isn’t a check of government ID/)
    on.unmount()
    open('/', guest({ profiles: [], briefs: [] }))
    expect(await screen.findByText(/Stock photos on this site are illustrations/)).toBeInTheDocument()
  })
})

it('drops a support draft and a private proof when the account changes', async () => {
  const { user } = open('/support', released({ me: member }))
  await user.type(await screen.findByLabelText('What do you need?'), 'for my eyes only')
  server.state = snapshot(released({ me: other }))
  fireEvent(window, new Event('focus'))
  await waitFor(() => expect(screen.getByLabelText('What do you need?')).toHaveValue(''))
})
