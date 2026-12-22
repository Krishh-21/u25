// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { BriefDraft, ProfileFields } from '../../../shared/contracts.ts'
import { brief, cafe, collab, fail, gift, mira, open, server, snapshot, tara } from './kit.test.util.tsx'

const photo = new File(['x'], 'shot.png', { type: 'image/png' })

describe('workspace', () => {
  it('puts a creator’s next decision first', async () => {
    open('/workspace', { me: mira, collabs: [
      collab('c1', { senderId: 'cafe', recipientId: 'mira', title: 'New offer' }), collab('c2', { title: 'Old film', stage: 'completed' }),
    ], briefs: [brief('b1', { category: 'Beauty', title: 'Skin film' })] })
    const next = await screen.findByRole('region', { name: 'Your move' })
    expect(within(next).getByRole('link', { name: /New offer/ })).toHaveAttribute('href', '/inbox/c1')
    expect(screen.getByRole('region', { name: 'Not confirmed yet' })).toHaveTextContent('₹8,000')
    expect(screen.getByRole('link', { name: /Skin film/ })).toBeInTheDocument()
  })
  it('gives a brand its briefs and shortlist', async () => {
    open('/workspace', { me: cafe, saved: ['tara'], briefs: [brief('b1', { applicants: 4 })] })
    const mine = await screen.findByRole('region', { name: 'Your briefs' })
    expect(within(mine).getByRole('link', { name: /Summer menu film/ })).toBeInTheDocument()
    expect(within(mine).getByText('4 applicants')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Shortlist' })).getByRole('link', { name: /Tara Rao/ })).toBeInTheDocument()
  })
  it('nudges a draft profile', async () => {
    open('/workspace', { me: { ...tara, published: false }, briefs: [] })
    expect(await screen.findByRole('link', { name: 'Finish your profile' })).toBeInTheDocument()
  })
})

describe('profile editor', () => {
  it('edits, uploads and saves only editable fields', async () => {
    const { user } = open('/workspace/profile', { me: tara })
    server.on('POST media', () => ({ url: '/uploads/new.webp' }))
    server.on<ProfileFields>('PATCH me', body => snapshot({ me: { ...tara, ...body } }))
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Tara R')
    await user.upload(screen.getByLabelText('Profile photo'), photo)
    await waitFor(() => expect(document.querySelector('img[src="/uploads/new.webp"]')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Add a piece' }))
    await user.type(screen.getAllByLabelText('Piece title')[2], 'Third')
    await user.type(screen.getAllByLabelText('Link')[2], 'https://a.test/third')
    await user.click(screen.getByRole('button', { name: 'Move Third up' }))
    await user.click(screen.getByRole('button', { name: 'Remove Blue flowers' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Profile saved')
    const [sent] = server.sent<ProfileFields>('PATCH me')
    expect(sent).toMatchObject({ name: 'Tara R', avatar: '/uploads/new.webp' })
    expect(sent.portfolio.map(w => w.title)).toEqual(['Rooftop story', 'Third'])
    expect(sent).not.toHaveProperty('id')
  })
  it('explains invalid files and unfinished pieces', async () => {
    const { user } = open('/workspace/profile', { me: tara })
    const input = await screen.findByLabelText('Profile photo')
    await userEvent.setup({ applyAccept: false }).upload(input, new File(['x'], 'a.gif', { type: 'image/gif' }))
    expect(await screen.findByText(/JPEG, PNG or WebP/, { selector: '[role=alert]' })).toBeInTheDocument()
    server.on('POST media', () => fail(413, 'BIG', 'That photo is too large.'))
    await user.upload(input, photo)
    expect(await screen.findByText('That photo is too large.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add a piece' }))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(screen.getAllByLabelText('Piece title')[2]).toHaveAccessibleDescription(/title/)
    expect(server.sent('PATCH me')).toEqual([])
  })
  it.each(['', 'application/octet-stream'])('reads the extension when the browser gives the type as "%s"', async type => {
    open('/workspace/profile', { me: tara })
    server.on('POST media', () => ({ url: '/uploads/leopard.webp' }))
    const input = await screen.findByLabelText('Profile photo')
    const any = userEvent.setup({ applyAccept: false })
    await any.upload(input, new File(['x'], 'notes.txt', { type }))
    expect(await screen.findByText(/Choose a JPEG, PNG or WebP/)).toBeInTheDocument()
    await any.upload(input, new File(['x'], 'fake.webp', { type: 'image/gif' }))
    expect(server.sent('POST media')).toEqual([])
    await any.upload(input, new File(['bytes'], 'Leopard.WEBP', { type }))
    await waitFor(() => expect(document.querySelector('img[src="/uploads/leopard.webp"]')).toBeInTheDocument())
    const [sent] = server.sent<Blob>('POST media')
    expect(sent.type).toBe('image/webp')
    expect(await sent.text()).toBe('bytes')
  })
  it('keeps typing safe from background updates', async () => {
    const { user } = open('/workspace/profile', { me: tara })
    const name = await screen.findByLabelText('Name')
    await user.type(name, ' edited')
    server.state = snapshot({ me: { ...tara, name: 'Server name' } })
    fireEvent(window, new Event('focus'))
    await waitFor(() => expect(server.sent('GET state').length).toBeGreaterThan(1))
    expect(name).toHaveValue('Tara Rao edited')
  })
})

describe('new brief', () => {
  it('posts a complete gift brief', async () => {
    const { user, at } = open('/briefs/new', { me: cafe })
    server.on<BriefDraft>('POST briefs', body => snapshot({ me: cafe, briefs: [{ ...brief('b9'), ...body }] }))
    await user.click(await screen.findByRole('button', { name: 'Post brief' }))
    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription(/3 characters/)
    await user.type(screen.getByLabelText('Title'), 'Sunday tasting')
    await user.type(screen.getByLabelText('The idea'), 'Come and eat with us')
    await user.selectOptions(screen.getByLabelText('Craft'), 'Food')
    await user.type(screen.getByLabelText('Where'), 'Bengaluru')
    await user.type(screen.getByLabelText('Applications close'), '2035-04-01')
    await user.click(screen.getByRole('radio', { name: /^Gift/ }))
    await user.type(screen.getByLabelText('The perk'), 'Two night stay')
    await user.type(screen.getByLabelText('Arrives by'), '2035-05-01')
    await user.click(screen.getByRole('button', { name: 'Post brief' }))
    await waitFor(() => expect(at()).toBe('/briefs/b9'))
    expect(server.sent<BriefDraft>('POST briefs')).toEqual([{
      title: 'Sunday tasting', description: 'Come and eat with us', category: 'Food', location: 'Bengaluru', remote: false,
      languages: [], image: '', deadline: '2035-04-01', terms: gift,
    }])
  })
})

describe('saved', () => {
  it('collects people and briefs', async () => {
    const { user } = open('/saved', { me: mira, saved: ['tara', 'b1'] })
    expect(await screen.findByRole('link', { name: /Tara Rao/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Summer menu film/ })).toBeInTheDocument()
    server.on('DELETE saved/tara', () => ({ saved: [] }))
    await user.click(screen.getByRole('button', { name: 'Remove Tara Rao from saved' }))
    expect(await screen.findByRole('heading', { name: /Nothing saved/ })).toBeInTheDocument()
  })
})

describe('settings', () => {
  it('changes a password for real members only', async () => {
    const sample = open('/settings', { me: mira })
    expect(await screen.findByText(/Sample accounts share/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Current password')).toBeNull()
    sample.unmount()
    const { user } = open('/settings', { me: { ...mira, demo: false } })
    server.on('PUT auth/password', () => fail(400, 'WRONG', 'That is not your current password.'))
    await user.type(await screen.findByLabelText('Current password'), 'old password')
    await user.type(screen.getByLabelText('New password'), 'new password 1')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByText('That is not your current password.')).toBeInTheDocument()
    server.on('PUT auth/password', () => ({}))
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByText('Password changed')).toBeInTheDocument()
    expect(server.sent('PUT auth/password')[1]).toEqual({ current: 'old password', password: 'new password 1' })
  })
  it('pauses requests, hides the listing and unblocks', async () => {
    const { user } = open('/settings', { me: mira, blocked: ['tara'] })
    server.on<Partial<ProfileFields>>('PATCH me', body => snapshot({ me: { ...server.state.me!, ...body }, blocked: ['tara'] }))
    await user.click(await screen.findByRole('checkbox', { name: /Taking direct requests/ }))
    await user.click(screen.getByRole('checkbox', { name: /Listed publicly/ }))
    await waitFor(() => expect(server.sent('PATCH me')).toEqual([{ available: false }, { published: false }]))
    server.on('DELETE blocks/tara', () => ({ blocked: [] }))
    await user.click(screen.getByRole('button', { name: 'Unblock Tara Rao' }))
    expect(await screen.findByText(/You haven’t blocked anyone/)).toBeInTheDocument()
  })
})
