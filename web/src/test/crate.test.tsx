// @vitest-environment jsdom
import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { maker, open } from './kit.test.util.tsx'

const people = [maker('tara', 'Fashion', 2), maker('mira', 'Fashion'), maker('kabir', 'Film', 2), maker('dev', 'Music')]

const crate = () => screen.getByRole('region', { name: 'Dig through the crate' })
const tabs = () => within(crate()).getAllByRole('tab')
const front = () => within(crate()).getByRole('tab', { selected: true })
const tab = (name: RegExp) => within(crate()).getByRole('tab', { name })
const sleeve = (n: number) => crate().querySelectorAll('.sleeve')[n]

describe('the record crate', () => {
  it('puts a different craft behind each tab first, then whatever else fits', async () => {
    open('/', { profiles: people })
    await screen.findByRole('heading', { name: 'Dig through the crate' })
    expect(tabs().map(t => t.textContent)).toEqual([
      'Fashion: tara 1 by Tara Rao', 'Film: kabir 1 by Kabir Rao', 'Music: dev 1 by Dev Rao',
      'Fashion: mira 1 by Mira Rao', 'Fashion: tara 2 by Tara Rao', 'Film: kabir 2 by Kabir Rao',
    ])
  })

  it('holds eight pieces at most, and stays away when there are too few', async () => {
    const crafts = ['Fashion', 'Film', 'Music', 'Food', 'Dance', 'Art', 'Design', 'Travel', 'Writing']
    const full = open('/', { profiles: crafts.map((c, i) => maker('m' + i, c)) })
    await screen.findByRole('heading', { name: 'Dig through the crate' })
    expect(tabs()).toHaveLength(8)
    full.unmount()
    open('/', { profiles: [maker('tara', 'Fashion'), maker('mira', '')] })
    await screen.findByRole('heading', { level: 1 })
    expect(screen.queryByRole('region', { name: 'Dig through the crate' })).toBeNull()
  })

  it('brings a piece to the front by tab, arrow key or button', async () => {
    const { user } = open('/', { profiles: people })
    expect(await screen.findByRole('tab', { selected: true })).toHaveTextContent('tara 1')
    const link = () => within(crate()).getByRole('link', { name: /See the work/ })
    expect(link()).toHaveAttribute('href', '/p/tara/work/1')

    await user.click(tab(/dev 1/))
    expect(front()).toHaveTextContent('dev 1')
    const shown = within(crate()).getByRole('tabpanel', { name: /dev 1/ })
    expect(within(shown).getByRole('heading', { name: 'dev 1' })).toBeVisible()
    expect(shown).toHaveTextContent('Dev RaoDirection, Mumbai')
    expect(link()).toHaveAttribute('href', '/p/dev/work/1')

    await user.keyboard('{ArrowRight}')
    expect(front()).toHaveTextContent('mira 1')
    expect(front()).toHaveFocus()
    await user.keyboard('{End}{ArrowRight}')
    expect(front()).toHaveTextContent('tara 1')
    await user.keyboard('{ArrowLeft}')
    expect(front()).toHaveTextContent('kabir 2')
    await user.keyboard('{Home}')
    expect(front()).toHaveFocus()
    expect(tabs().filter(t => t.tabIndex === 0)).toEqual([front()])

    await user.click(screen.getByRole('button', { name: 'Previous record' }))
    expect(front()).toHaveTextContent('kabir 2')
    await user.click(screen.getByRole('button', { name: 'Next record' }))
    await user.click(screen.getByRole('button', { name: 'Next record' }))
    expect(front()).toHaveTextContent('kabir 1')
  })

  it('opens the front sleeve, and only pulls the others forward', async () => {
    const { user, at } = open('/', { profiles: people })
    await screen.findByRole('tab', { selected: true })
    await user.click(sleeve(1))
    expect(at()).toBe('/')
    expect(front()).toHaveTextContent('kabir 1')
    await user.click(sleeve(1))
    expect(at()).toBe('/p/kabir/work/1')
  })

  it('never moves by itself for someone who asked for less motion', async () => {
    open('/', { profiles: people })
    await screen.findByRole('tab', { selected: true })
    expect(crate().querySelector('.turn-line')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Stop flipping records' })).toBeNull()
  })
})
