// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { brief, cafe, collab, mira, open, tara } from './kit.test.util.tsx'

const steps = async () => within(await screen.findByRole('region', { name: 'Get going' }))
describe('first steps', () => {
  it('shows a new creator what to do, and what is done', async () => {
    const { user, at } = open('/workspace', { me: { ...tara, avatar: '' } })
    const list = await steps()
    expect(list.getByText('1 of 3 done')).toBeInTheDocument()
    expect(list.getByText('Add a piece of work').closest('li')).toHaveTextContent('done')
    expect(list.getByRole('link', { name: 'Add a photo of you' })).toHaveAttribute('href', '/workspace/profile')
    expect(screen.queryByText('Nothing is waiting on you.')).toBeNull()
    await user.click(list.getByRole('link', { name: 'Apply to a casting call' }))
    expect(at()).toBe('/briefs')
  })
  it('gives a brand its own, and offers a channel once', async () => {
    open('/workspace', { me: cafe, briefs: [brief('b1')], social: { youtube: true, instagram: false, practice: true }, connections: [] })
    const list = await steps()
    expect(list.getAllByRole('listitem').map(li => li.querySelector('b')!.textContent)).toEqual(['Add your logo or a photo', 'Post your first brief', 'Connect a channel', 'Ask a creator'])
    expect(screen.queryByRole('region', { name: 'Social accounts' })).toBeNull()
  })
  it.each([['a project exists', { me: mira, collabs: [collab('c1')] }], ['the profile is private', { me: { ...mira, published: false } }]])('steps aside when %s', async (_why, state) => {
    open('/workspace', state)
    expect(await screen.findByRole('region', { name: 'Your move' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Get going' })).toBeNull()
  })
})

it('puts what people check first beside the name, once', async () => {
  open('/p/tara', { profiles: [{ ...tara, completed: 2 }, cafe], reviews: [{ id: 'r1', profileId: 'tara', authorId: 'cafe', stars: 5, text: 'Great', at: '2026-12-01T10:00:00.000Z' }] })
  const head = within((await screen.findByRole('heading', { level: 1, name: 'Tara Rao' })).parentElement!)
  expect(head.getByText('Starts at').parentElement).toHaveTextContent('₹5,000')
  expect(head.getByText('Speaks').parentElement).toHaveTextContent('Hindi, English')
  expect(head.getByText('Finished here').parentElement).toHaveTextContent('2 projects')
  expect(head.getByRole('link', { name: '1, read them' })).toHaveAttribute('href', '#reviews-title')
  expect(screen.getAllByText('Starts at')).toHaveLength(1)
})

it('leaves the phone tabs off setup, so its buttons are in reach', async () => {
  open('/onboarding', { me: { ...mira, published: false } })
  await screen.findByRole('button', { name: 'Continue' })
  expect(screen.queryByRole('navigation', { name: 'Shortcuts' })).toBeNull()
})
