// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { maker, open } from './kit.test.util.tsx'

const moving = () => vi.stubGlobal('matchMedia', (query: string) => ({
  matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
}))
const line = (section: string) => document.querySelector(section + ' .turn-line span')!
// jsdom has no animations, and React then listens for the older name.
const turnOver = (section: string) => { for (const name of ['animationend', 'webkitAnimationEnd']) fireEvent(line(section), new Event(name, { bubbles: true })) }
const sheet = () => screen.getByRole('region', { name: 'Example offer' })
const front = () => within(screen.getByRole('region', { name: 'Dig through the crate' })).getByRole('tab', { selected: true })
const point = (el: Element, x: number) => fireEvent.pointerMove(el, { pointerType: 'mouse', clientX: x, clientY: 5 })

describe('example offers', () => {
  it('go round by themselves, and wait while someone reads or stops them', async () => {
    moving()
    const { user } = open('/')
    expect(await screen.findByRole('radio', { name: 'Paid + perks' })).toBeChecked()
    turnOver('.exchange')
    expect(screen.getByRole('radio', { name: 'Unpaid' })).toBeChecked()
    expect(sheet()).toHaveTextContent('Credit, no pay')
    turnOver('.exchange')
    turnOver('.exchange')
    expect(screen.getByRole('radio', { name: 'Paid' })).toBeChecked()

    fireEvent.pointerEnter(document.querySelector('.sheets')!, { pointerType: 'mouse' })
    expect(line('.exchange')).toHaveClass('held')
    fireEvent.pointerLeave(document.querySelector('.sheets')!)
    expect(line('.exchange')).not.toHaveClass('held')

    await user.click(screen.getByRole('radio', { name: 'Gift' }))
    expect(sheet()).toHaveTextContent('Nothing owed in return')
    expect(line('.exchange')).toHaveClass('slow')
    await user.click(screen.getByRole('button', { name: 'Stop switching examples' }))
    expect(line('.exchange')).toHaveClass('held')
    await user.click(screen.getByRole('button', { name: 'Keep switching examples' }))
    expect(line('.exchange')).not.toHaveClass('held')
  })
})

describe('the record crate', () => {
  it('turns by itself, waits while someone looks, and stops when asked', async () => {
    moving()
    const { user } = open('/', { profiles: [maker('tara', 'Fashion'), maker('kabir', 'Film'), maker('dev', 'Music')] })
    await screen.findByRole('tab', { selected: true })
    turnOver('.crate')
    expect(front()).toHaveTextContent('kabir 1')
    turnOver('.crate')
    turnOver('.crate')
    expect(front()).toHaveTextContent('tara 1')

    // The page scrolling under a resting mouse is not someone pointing at a record.
    const box = document.querySelector('.crate-box')!
    point(box, 40)
    point(box, 40)
    expect(line('.crate')).not.toHaveClass('held')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    point(box, 44)
    expect(line('.crate')).toHaveClass('held')
    // A mouse left lying on the crate must not stop it for good.
    act(() => { vi.advanceTimersByTime(3000) })
    expect(line('.crate')).not.toHaveClass('held')
    point(box, 48)
    fireEvent.pointerLeave(box)
    expect(line('.crate')).not.toHaveClass('held')
    vi.useRealTimers()

    await user.click(screen.getByRole('button', { name: 'Next record' }))
    expect(line('.crate')).toHaveClass('slow')
    turnOver('.crate')
    expect(line('.crate')).not.toHaveClass('slow')
    await user.click(screen.getByRole('button', { name: 'Stop flipping records' }))
    expect(line('.crate')).toHaveClass('held')
    await user.click(screen.getByRole('button', { name: 'Keep flipping records' }))
    expect(line('.crate')).not.toHaveClass('held')
  })
})
