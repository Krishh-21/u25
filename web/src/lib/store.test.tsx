// @vitest-environment jsdom
import { act, render, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from '../../../shared/api.ts'
import type { Snapshot } from '../../../shared/contracts.ts'
import { mira, snapshot, tara } from '../test/kit.test.util.tsx'
import { StoreProvider, useStore } from './store.tsx'

const a = snapshot({ me: { ...mira, demo: false } })
const b = snapshot({ me: { ...tara, demo: false } })
const guest = snapshot()

type Held<T> = { resolve: (value: T) => void, reject: (error: unknown) => void }
function held<T>() {
  const list: Held<T>[] = []
  return { list, next: () => new Promise<T>((resolve, reject) => { list.push({ resolve, reject }) }) }
}
let store: ReturnType<typeof useStore>
function Probe() {
  store = useStore()
  return null
}
const state = vi.spyOn(api, 'state')
const who = () => store.data?.me?.id ?? 'guest'
const see = (next: Snapshot) => act(async () => {
  state.mockResolvedValue(next)
  await store.refresh()
})
async function start(first: Snapshot) {
  state.mockReset().mockResolvedValue(first)
  render(<StoreProvider><Probe /></StoreProvider>)
  await waitFor(() => expect(store.data).not.toBeNull())
}
beforeEach(() => { state.mockReset() })

describe('reads that overlap', () => {
  it('never lets a slow read for the last account replace a newer one', async () => {
    await start(a)
    const reads = held<Snapshot>()
    state.mockImplementation(reads.next)
    await act(async () => {
      const both = [store.refresh(), store.refresh()]
      reads.list[1].resolve(b)
      await both[1]
      reads.list[0].resolve(a)
      await both[0]
    })
    expect(who()).toBe('tara')
  })
  it('does not report an old failure over a newer success', async () => {
    await start(a)
    const reads = held<Snapshot>()
    state.mockImplementation(reads.next)
    await act(async () => {
      const both = [store.refresh(), store.refresh()]
      reads.list[1].resolve(b)
      await both[1]
      reads.list[0].reject(new Error('slow and lost'))
      await both[0]
    })
    expect(store.failure).toBeNull()
    expect(who()).toBe('tara')
  })
  it('still shows each answer that arrives in order', async () => {
    await start(guest)
    const reads = held<Snapshot>()
    state.mockImplementation(reads.next)
    await act(async () => {
      const both = [store.refresh(), store.refresh()]
      reads.list[0].resolve(a)
      await both[0]
      expect(reads.list).toHaveLength(2)
      reads.list[1].resolve(b)
      await both[1]
    })
    expect(who()).toBe('tara')
  })
})

describe('a change that finishes after someone else arrived', () => {
  const late = async (first: Snapshot, meanwhile: Snapshot, answer: Snapshot, exit?: string) => {
    await start(first)
    const calls = held<Snapshot>()
    let result!: ReturnType<typeof store.run>
    await act(async () => { result = store.run(calls.next, 'Saved for you', exit) })
    await see(meanwhile)
    await act(async () => {
      calls.list[0].resolve(answer)
      await result
    })
    return result
  }
  it.each([['another member', b], ['a guest', guest]])('drops a save once this tab belongs to %s', async (_, meanwhile) => {
    expect(await late(a, meanwhile, a)).toMatchObject({ ok: false, message: '' })
    expect(store.data).toBe(meanwhile)
    expect(store.toasts).toEqual([])
  })
  it('drops a login or logout that lost to a newer sign-in, and asks who is here', async () => {
    expect(await late(guest, b, a)).toMatchObject({ ok: false, message: '' })
    expect(who()).toBe('tara')
  })
  it('drops a logout that finishes after the next person signed in', async () => {
    expect(await late(a, b, guest)).toMatchObject({ ok: false, message: '' })
    expect(who()).toBe('tara')
  })
  it('keeps a login, a logout and a closure that a read noticed first', async () => {
    expect(await late(guest, a, a)).toMatchObject({ ok: true })
    expect(who()).toBe('mira')
    expect(store.toasts.map(t => t.text)).toEqual(['Saved for you'])
    expect(await late(a, guest, guest, '/account-closed')).toMatchObject({ ok: true })
    expect(who()).toBe('guest')
    expect(store.exit).toBe('/account-closed')
  })
  it('keeps ordinary logins and logouts', async () => {
    await start(guest)
    await act(async () => { expect(await store.run(async () => a)).toMatchObject({ ok: true }) })
    expect(who()).toBe('mira')
    await act(async () => { expect(await store.run(async () => guest)).toMatchObject({ ok: true }) })
    expect(who()).toBe('guest')
  })
})

describe('a session change announced while a change is on its way', () => {
  it('asks again afterwards, so an answer for the last account cannot stay', async () => {
    await start(a)
    const calls = held<Snapshot>()
    const reads = held<Snapshot>()
    let saved!: ReturnType<typeof store.run>
    await act(async () => { saved = store.run(calls.next) })
    state.mockImplementation(reads.next)
    const tab = new BroadcastChannel('featfolk-session')
    tab.postMessage('refresh')
    await waitFor(() => expect(reads.list).toHaveLength(1))
    tab.close()
    // The save answers for the old session first, which makes the read in progress too old to trust.
    await act(async () => {
      calls.list[0].resolve(a)
      await saved
      reads.list[0].resolve(b)
    })
    expect(who()).toBe('mira')
    await waitFor(() => expect(reads.list).toHaveLength(2))
    await act(async () => { reads.list[1].resolve(b) })
    expect(who()).toBe('tara')
  })
})

describe('an answer that arrives after someone else did', () => {
  const late = async (first: Snapshot, meanwhile: Snapshot[], throughSignOut?: boolean, fail?: boolean) => {
    await start(first)
    const calls = held<string>()
    let result!: Promise<unknown>
    await act(async () => { result = store.ask(calls.next, throughSignOut) })
    for (const next of meanwhile) await see(next)
    await act(async () => {
      if (fail) calls.list[0].reject(new ApiError(400, 'X', 'About the last person'))
      else calls.list[0].resolve('private')
      await result
    })
    return result
  }
  const dropped = { ok: false, message: '' }
  const kept = { ok: true, data: 'private' }
  it('is dropped, even if the first person came back', async () => {
    expect(await late(a, [b])).toEqual(dropped)
    expect(await late(a, [guest])).toEqual(dropped)
    expect(await late(guest, [b])).toEqual(dropped)
    expect(await late(a, [b, a])).toEqual(dropped)
    expect(await late(guest, [b, guest])).toEqual(dropped)
    expect(await late(a, [b], false, true)).toEqual(dropped)
  })
  it('is kept while nobody changed', async () => {
    expect(await late(a, [a])).toEqual(kept)
    expect(await late(guest, [guest])).toEqual(kept)
  })
  it('lets a reset outlast only the sign-out it causes', async () => {
    expect(await late(a, [guest], true)).toEqual(kept)
    expect(await late(a, [b], true)).toEqual(dropped)
    expect(await late(a, [guest, b], true)).toEqual(dropped)
    expect(await late(a, [guest, b, guest], true)).toEqual(dropped)
  })
})

describe('a quiet refresh', () => {
  it('redraws nothing when nothing changed', async () => {
    await start(guest)
    const before = store
    await act(async () => { expect(await store.poll()).toBe(true) })
    expect(store).toBe(before)
  })
  it('gives way to a read or a change that is already on its way', async () => {
    await start(guest)
    const reads = held<Snapshot>()
    state.mockClear().mockImplementation(reads.next)
    await act(async () => {
      const read = store.refresh()
      expect(await store.poll()).toBe(false)
      reads.list[0].resolve(guest)
      expect(await read).toBe(true)
      const changes = held<Snapshot>()
      const change = store.run(changes.next)
      await Promise.resolve()
      expect(await store.poll()).toBe(false)
      changes.list[0].resolve(a)
      await change
    })
    expect(state).toHaveBeenCalledTimes(1)
  })
})

describe('a signed-out visitor who stays on a page', () => {
  const badge = { provider: 'youtube' as const, label: 'Tara Draws', url: null, checkedAt: '2026-12-20T00:00:00Z', expiresAt: '2027-01-10T00:00:00Z', practice: false }
  const later = async (first: Snapshot) => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await start(first)
      const before = state.mock.calls.length
      await act(async () => { await vi.advanceTimersByTimeAsync(21_000) })
      return state.mock.calls.length - before
    } finally { vi.useRealTimers() }
  }
  // An open profile asks for itself. See badges.test.tsx.
  it.each([['someone shows a badge', [badge]], ['nobody does', undefined]])('isn’t polled for on every page, whether or not %s', async (_, socials) => {
    expect(await later({ ...guest, profiles: [{ ...tara, socials }] })).toBe(0)
  })
})
