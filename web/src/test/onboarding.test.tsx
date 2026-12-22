// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Profile, ProfileFields, Snapshot } from '../../../shared/contracts.ts'
import { cafe, fail, mira, open, released, server } from './kit.test.util.tsx'

const route = 'PATCH me/onboarding'
const work = (n: number) => ({ title: `Piece ${n}`, image: '', url: `https://work.example.test/${n}`, role: '' })
const draft = (over: Partial<Profile> = {}): Profile => ({ ...mira, demo: false, published: false, portfolio: [work(1)], ...over })
/** Behaves like the service: private profiles only, and a new piece goes in front. */
const accept = () => server.on<Partial<ProfileFields>>(route, ({ portfolio, ...body }) => {
  const me = server.state.me!
  if (me.published) return fail(409, 'CONFLICT', 'Your profile is already public.')
  if (portfolio && me.portfolio.length >= 12) return fail(409, 'CONFLICT', 'Your portfolio is full.')
  return { me: { ...me, ...body, portfolio: [...portfolio ?? [], ...me.portfolio] } }
})
const toLast = async (user: UserEvent) => {
  for (const title of ['Introduce', 'What', 'What’s welcome']) {
    await screen.findByRole('heading', { level: 1, name: new RegExp(`^${title}`) })
    await user.click(screen.getByRole('button', { name: 'Continue' }))
  }
  await screen.findByRole('heading', { name: 'Show one thing' })
}
const elsewhere = async (me: Profile) => {
  server.state = { ...server.state, me }
  fireEvent(window, new Event('focus'))
}
const copies = [['a local copy', (over: Partial<Snapshot>) => over], ['a released site', released]] as const

describe.each(copies)('setting up a profile on %s', (_, on) => {
  const roles: [string, Partial<Profile>][] = [['creator', {}], ['brand', { ...cafe, demo: false, published: false, portfolio: [work(1)] }]]
  it.each(roles)('saves every %s step privately, and sends only the new piece', async (_role, over) => {
    const { user, at } = open('/onboarding?next=/propose/tara', on({ me: draft(over) }))
    accept()
    await toLast(user)
    await user.type(screen.getByLabelText('Piece title'), ' New one ')
    await user.type(screen.getByLabelText('Link'), 'https://work.example.test/new')
    await user.click(screen.getByRole('button', { name: 'Publish profile' }))
    await waitFor(() => expect(at()).toBe('/propose/tara'))
    const sent = server.sent(route)
    expect(sent).toHaveLength(4)
    expect(sent.slice(0, 3).some(part => 'published' in part || 'portfolio' in part)).toBe(false)
    expect(sent[3]).toEqual({ portfolio: [{ title: 'New one', image: '', url: 'https://work.example.test/new', role: '' }], published: true })
    expect(server.state.me!.portfolio.map(w => w.title)).toEqual(['New one', 'Piece 1'])
    expect(server.sent('PATCH me')).toEqual([])
  })
})

describe('the last step', () => {
  const full = Array.from({ length: 12 }, (_, i) => work(i))
  it('sends a full collection to the editor, and still publishes without adding work', async () => {
    const { user, at } = open('/onboarding', { me: draft({ portfolio: full }) })
    accept()
    await toLast(user)
    expect(screen.queryByLabelText('Piece title')).toBeNull()
    expect(screen.getByText(/already have 12 pieces/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit your work' })).toHaveAttribute('href', '/workspace/profile')
    await user.click(screen.getByRole('button', { name: 'Publish profile' }))
    await waitFor(() => expect(at()).toBe('/workspace'))
    expect(server.sent(route).at(-1)).toEqual({ published: true })
    expect(server.state.me!.portfolio).toEqual(full)
  })
  it('keeps what was typed when another tab filled the last place', async () => {
    const { user, at } = open('/onboarding', { me: draft({ portfolio: full.slice(1) }) })
    accept()
    await toLast(user)
    await user.type(screen.getByLabelText('Piece title'), 'One too many')
    await user.type(screen.getByLabelText('Link'), 'https://work.example.test/new')
    server.state = { ...server.state, me: draft({ portfolio: full }) }
    await user.click(screen.getByRole('button', { name: 'Publish profile' }))
    expect(await screen.findByText(/already have 12 pieces/)).toBeInTheDocument()
    expect(screen.getByLabelText('Piece title')).toHaveValue('One too many')
    expect(server.state.me!.published).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Publish profile' }))
    await waitFor(() => expect(at()).toBe('/workspace'))
    expect(server.sent(route).at(-1)).toEqual({ published: true })
  })
  it('keeps it private on request, once, and says when that fails', async () => {
    const { user, at } = open('/onboarding', { me: draft() })
    accept()
    await toLast(user)
    await user.type(screen.getByLabelText('Piece title'), 'Quiet one')
    await user.type(screen.getByLabelText('Link'), 'https://work.example.test/new')
    server.on(route, () => fail(500, 'X', 'Could not save that.'))
    await user.click(screen.getByRole('button', { name: 'Keep it private for now' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save that.')
    const failed = server.sent(route).length
    accept()
    await user.dblClick(screen.getByRole('button', { name: 'Keep it private for now' }))
    await waitFor(() => expect(at()).toBe('/workspace'))
    expect(server.sent(route)).toHaveLength(failed + 1)
    expect(server.sent(route).at(-1)).not.toHaveProperty('published')
    expect(server.state.me!.portfolio).toHaveLength(2)
  })
})

it('says when the country is missing', async () => {
  const { user } = open('/onboarding', { me: draft({ country: '' }) })
  accept()
  await user.click(await screen.findByRole('button', { name: 'Continue' }))
  const country = screen.getByLabelText('Country')
  expect(country).toHaveAccessibleDescription('Add a country.')
  expect(country).toHaveAttribute('aria-invalid', 'true')
  await waitFor(() => expect(country).toHaveFocus())
  expect(server.sent(route)).toEqual([])
})

describe('a profile that is already public', () => {
  it.each([['/onboarding', '/workspace/profile'], ['/onboarding?next=/propose/tara', '/propose/tara'], ['/onboarding?next=//evil.example', '/workspace']])('leaves %s for %s', async (path, to) => {
    const { at } = open(path, { me: draft({ published: true }) })
    await waitFor(() => expect(at()).toBe(to))
    expect(screen.queryByText(/private draft/)).toBeNull()
  })
  it('stops saving once another tab publishes it, and keeps the draft to copy', async () => {
    const { user, at } = open('/onboarding', { me: draft() })
    accept()
    await user.type(await screen.findByLabelText('One line about what you do'), ' and more')
    await elsewhere(draft({ published: true }))
    const note = await screen.findByText(/Your profile is public now/)
    expect(within(note.parentElement!).getByRole('link', { name: 'Open the profile editor' })).toHaveAttribute('href', '/workspace/profile')
    expect(at()).toBe('/onboarding')
    expect(screen.getByLabelText('One line about what you do')).toHaveValue('Mira Rao makes things and more')
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    expect(screen.queryByText(/private draft/)).toBeNull()
    await user.type(screen.getByLabelText('City'), '{Enter}')
    expect(server.sent(route)).toEqual([])
  })
  it('is refused by the service when this tab has not caught up', async () => {
    const { user } = open('/onboarding', { me: draft() })
    accept()
    await screen.findByRole('button', { name: 'Continue' })
    server.state = { ...server.state, me: draft({ published: true }) }
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(await screen.findByText(/Your profile is public now/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Introduce yourself')
    expect(server.state.me!.headline).toBe(mira.headline)
    expect(server.sent('PATCH me')).toEqual([])
  })
})
