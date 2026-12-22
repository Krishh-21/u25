// @vitest-environment jsdom
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Snapshot, SocialConnection, SocialOptions, SocialReview } from '../../../shared/contracts.ts'
import { fail, mira, open, released, server, site } from './kit.test.util.tsx'

const real: SocialOptions = { practice: false, instagram: true, youtube: true, dm: { handle: '@operator_inbox', url: 'https://ig.me/m/operator_inbox' } }
const practice: SocialOptions = { ...real, practice: true, dm: { handle: '@featfolk_practice', url: null } }
const member = { ...mira, demo: false }
const insta: SocialConnection = {
  id: 'ig', provider: 'instagram', label: '@mira.makes', url: 'https://www.instagram.com/mira.makes/', audience: 1204, method: 'dm', visible: true,
  checkedAt: '2026-12-20T06:00:00.000Z', expiresAt: '2027-01-17T06:00:00.000Z', practice: false,
}
const tube: SocialConnection = { ...insta, id: 'yt', provider: 'youtube', label: 'Mira Daily', url: 'https://www.youtube.com/channel/UC2', audience: undefined, method: 'youtube' }
const live = (over: Partial<Snapshot> = {}) => released({ me: member, social: real, ...over })
const behind = (connections: SocialConnection[], over: Partial<Snapshot> = {}) => live({ termsAccepted: false, connections, ...over })

describe('linked accounts while the terms wait', () => {
  const gate = async () => {
    const dialog = await screen.findByRole('dialog', { name: 'Our terms have changed' })
    return { dialog, box: within(dialog) }
  }
  const links = () => screen.queryByRole('group', { name: 'Your linked accounts' })
  const untouched = () => {
    expect(server.sent('POST me/terms')).toEqual([])
    expect(server.sent<{ visible: boolean }>('POST me/social/visibility').filter(sent => sent.visible)).toEqual([])
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
  }

  it('hides a shown account and offers no way to show it again', async () => {
    const { user, at } = open('/workspace', behind([insta, { ...tube, visible: false }]))
    const { dialog, box } = await gate()
    expect(box.getByText(/without agreeing\. Hiding takes it off your public profile/)).toBeInTheDocument()
    expect(box.queryByRole('button', { name: /Hide Mira Daily/ })).toBeNull()
    server.on('POST me/social/visibility', () => ({ connections: [{ ...insta, visible: false }, { ...tube, visible: false }] }))
    await user.click(box.getByRole('button', { name: 'Hide @mira.makes from my profile' }))
    expect(await box.findByText('@mira.makes is hidden. Only you can see it now.')).toHaveFocus()
    expect(server.sent('POST me/social/visibility')).toEqual([{ id: 'ig', visible: false }])
    expect(box.queryByRole('button', { name: /Hide @mira/ })).toBeNull()
    expect(within(links()!).queryByRole('checkbox')).toBeNull()
    expect(box.queryByRole('button', { name: /show|check again|connect an/i })).toBeNull()
    expect(dialog).toHaveAttribute('open')
    expect(at()).toBe('/workspace')
    untouched()
  })

  it('asks in place before disconnecting, by keyboard alone', async () => {
    const { user, at } = open('/workspace', behind([insta, tube]))
    const { dialog, box } = await gate()
    const opener = box.getByRole('button', { name: 'Disconnect Mira Daily' })
    expect(opener).toHaveAttribute('aria-expanded', 'false')
    opener.focus()
    await user.keyboard('{Enter}')
    const sure = within(box.getByRole('group', { name: 'Disconnect Mira Daily?' }))
    expect(sure.getByText('Disconnect Mira Daily?')).toHaveFocus()
    expect(opener).toHaveAttribute('aria-expanded', 'true')
    expect(sure.getByText(/deletes the link from Featfolk/)).toBeInTheDocument()
    expect(server.sent('POST me/social/disconnect')).toEqual([])
    untouched()
    await user.keyboard('{Escape}')
    expect(box.queryByRole('group', { name: 'Disconnect Mira Daily?' })).toBeNull()
    expect(opener).toHaveFocus()
    expect(dialog).toHaveAttribute('open')
    await user.keyboard('{Enter}')
    await user.click(box.getByRole('button', { name: 'Keep it' }))
    expect(opener).toHaveFocus()
    await user.keyboard('{Enter}')
    server.on('POST me/social/disconnect', () => ({ connections: [insta] }))
    box.getByRole('button', { name: 'Yes, disconnect' }).focus()
    await user.keyboard('{Enter}')
    expect(await box.findByText('Mira Daily is disconnected.')).toHaveFocus()
    expect(server.sent('POST me/social/disconnect')).toEqual([{ id: 'yt' }])
    expect(box.queryByRole('button', { name: 'Disconnect Mira Daily' })).toBeNull()
    expect(box.getByRole('button', { name: 'Disconnect @mira.makes' })).toBeInTheDocument()
    expect(at()).toBe('/workspace')
    untouched()
  })

  it('keeps the result readable after the last one goes', async () => {
    const { user } = open('/workspace', behind([insta]))
    const { box } = await gate()
    await user.click(box.getByRole('button', { name: 'Disconnect @mira.makes' }))
    server.on('POST me/social/disconnect', () => ({ connections: [] }))
    await user.click(box.getByRole('button', { name: 'Yes, disconnect' }))
    expect(await box.findByText('@mira.makes is disconnected.')).toHaveFocus()
    expect(within(links()!).queryByRole('button')).toBeNull()
    expect(box.queryByText(/without agreeing\. Hiding/)).toBeNull()
  })

  it('explains a failure beside the account, then lets them try again', async () => {
    const { user } = open('/workspace', behind([insta]))
    const { box } = await gate()
    server.on('POST me/social/visibility', () => fail(500, 'X', 'Could not hide that.'))
    await user.click(box.getByRole('button', { name: /Hide @mira/ }))
    expect(await box.findByRole('alert')).toHaveTextContent('Could not hide that.')
    await waitFor(() => expect(box.getByRole('button', { name: /Hide @mira/ })).toHaveFocus())
    await user.click(box.getByRole('button', { name: 'Disconnect @mira.makes' }))
    expect(box.queryByRole('alert')).toBeNull()
    server.on('POST me/social/disconnect', () => fail(500, 'X', 'Try later.'))
    await user.click(box.getByRole('button', { name: 'Yes, disconnect' }))
    expect(await box.findByRole('alert')).toHaveTextContent('Try later.')
    await waitFor(() => expect(box.getByRole('button', { name: 'Yes, disconnect' })).toHaveFocus())
    untouched()
  })

  it('catches up when the account has already gone', async () => {
    const { user } = open('/workspace', behind([insta]))
    const { box } = await gate()
    server.on('POST me/social/visibility', () => {
      server.state = { ...server.state, connections: [] }
      return fail(404, 'NOT_FOUND', 'Connection is unavailable.')
    })
    await user.click(box.getByRole('button', { name: /Hide @mira/ }))
    expect(await box.findByText('@mira.makes is disconnected.')).toHaveFocus()
    expect(box.queryByRole('alert')).toBeNull()
    expect(box.queryByRole('button', { name: /@mira/ })).toBeNull()
  })

  it('drops an open question when another tab disconnects the account', async () => {
    const { user } = open('/workspace', behind([insta, tube]))
    const { box } = await gate()
    await user.click(box.getByRole('button', { name: 'Disconnect @mira.makes' }))
    server.state = { ...server.state, connections: [tube] }
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(box.queryByRole('group', { name: 'Disconnect @mira.makes?' })).toBeNull())
    expect(box.getByRole('button', { name: 'Disconnect Mira Daily' })).toBeInTheDocument()
  })

  it('says a shown account is still private on a hidden profile, and adds nothing without one', async () => {
    const view = open('/workspace', behind([insta], { me: { ...member, published: false } }))
    const { box } = await gate()
    expect(box.getByText(/It’ll show once you publish your profile/)).toBeInTheDocument()
    view.unmount()
    open('/workspace', behind([]))
    await gate()
    expect(links()).toBeNull()
  })
})

describe('the Google button', () => {
  it('shows the untouched mark beside its name on a real site only', async () => {
    const view = open('/connect?via=youtube', live())
    const button = await screen.findByRole('button', { name: 'Continue with Google' })
    const mark = button.querySelector('img')!
    expect(mark.getAttribute('src')).toMatch(/google-g.*\.png/)
    expect(mark.getAttribute('src')).not.toMatch(/^(https?:)?\/\//)
    expect(mark).toHaveAttribute('alt', '')
    expect(button).toHaveClass('google')
    expect(button).not.toHaveClass('accent')
    expect(screen.getByText(/isn’t a way to log in to Featfolk/)).toBeInTheDocument()
    view.unmount()
    open('/connect?via=youtube', { me: mira, social: practice })
    const made = await screen.findByRole('button', { name: 'Continue with a practice channel' })
    expect(made.querySelector('img')).toBeNull()
    expect(made).not.toHaveClass('google')
  })
  it('ships the file Google supplied, byte for byte', () => {
    expect(createHash('sha256').update(readFileSync('web/src/assets/google-g.png')).digest('hex'))
      .toBe('d1ce9c2af0b10a7333abc99bc706f9a6a199e5b65bf3e3009624f076b8638e6a')
  })
  it('keeps the outline and colours Google asks for', () => {
    const css = readFileSync('web/src/styles/connect.css', 'utf8')
    const rule = /\.btn\.google \{([^}]*)\}/.exec(css)![1]
    expect(rule).toMatch(/border: 1px solid #747775/)
    expect(rule).toMatch(/background: #fff;/)
    expect(rule).toMatch(/color: #1f1f1f/)
    expect(css).not.toMatch(/fonts\.(googleapis|gstatic)/)
  })
})

describe('what members are told', () => {
  const text = () => document.querySelector('main')!.textContent
  it('makes no promise that every account can send a message', async () => {
    open('/connect?via=instagram', live())
    await screen.findByRole('link', { name: 'Continue with a DM' })
    expect(text()).not.toMatch(/any account/i)
    expect(text()).toMatch(/Some accounts can’t send messages/)
  })
  it.each(['youtube', 'instagram'])('says who sees a %s link before and after login', async via => {
    const guest = open(`/connect?via=${via}`, { site, demoEnabled: false, social: real })
    await screen.findByRole('heading', { level: 1 })
    expect(text()).not.toMatch(/before anything is saved/)
    expect(text()).toMatch(/only shows on your profile if you turn that on/)
    guest.unmount()
    open(`/connect?via=${via}`, live())
    await screen.findByRole('heading', { level: 1 })
    expect(text()).not.toMatch(/before anything is saved/)
  })
  it('covers the token, the checks and the other channels before Google opens', async () => {
    open('/connect?via=youtube', live())
    await screen.findByRole('button', { name: 'Continue with Google' })
    expect(text()).toMatch(/encrypted access token/)
    expect(text()).toMatch(/when you confirm it, then once a day/)
    expect(text()).toMatch(/private matching tag/)
    expect(text()).toMatch(/up to a day/)
  })
  it('names an audience at review only when there is one', async () => {
    const review: SocialReview = { kind: 'review', id: 'try', method: 'youtube', expiresAt: new Date(Date.now() + 600_000).toISOString(), choices: [{ provider: 'youtube', label: 'Mira Daily', url: tube.url }] }
    server.pending = review
    const { user } = open('/connect?via=review', live())
    const show = await screen.findByRole('checkbox', { name: /Show on my public profile/ })
    await user.click(show)
    expect(text()).toMatch(/will see the name and date\./)
    expect(text()).toMatch(/once a day/)
  })
  it('says in settings what hiding, disconnecting and sharing mean', async () => {
    open('/settings', live({ connections: [insta, tube] }))
    const box = within((await screen.findByRole('heading', { level: 2, name: 'Social accounts' })).closest('section')!)
    expect(box.getByText(/Hiding only takes an account off your public profile\. Disconnecting deletes it from Featfolk/)).toBeInTheDocument()
    expect(box.getByText(/More than one person can manage an account/)).toHaveTextContent(/counts show only when the platform gives one/)
    expect(box.getAllByText(/Changed your username\?/)).toHaveLength(1)
  })
  it.each(['/connect', '/how-it-works'])('explains shared access and missing counts to anyone on %s', async path => {
    open(path, { site, demoEnabled: false, social: real })
    await screen.findByRole('heading', { level: 1 })
    expect(text()).toMatch(/More than one person can manage an account/)
    expect(text()).toMatch(/counts show only when the platform gives one/)
  })
  it('tells the whole story in the privacy notice', async () => {
    open('/privacy', { site, demoEnabled: false, social: real })
    await screen.findByRole('heading', { level: 1, name: 'Privacy notice' })
    for (const words of [
      /signed message tells us which account sent it/, /encrypted access token/, /once a day/, /private matching tag/, /can’t be read back/,
      /until our Google access is removed/, /straight away/, /up to a day/, /receipt.*7 days/, /change your Instagram username/, /Disconnecting deletes it from Featfolk/,
    ]) expect(text()).toMatch(words)
    expect(text()).not.toMatch(/undefined|any account/)
  })
})
