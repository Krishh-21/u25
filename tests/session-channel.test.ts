import { afterEach, expect, it, vi } from 'vitest'
import { api, watchSession } from '../shared/api.ts'

afterEach(() => vi.unstubAllGlobals())
it('only announces completed session changes with a constant signal, and cleans up listeners', async () => {
  const refresh = vi.fn()
  let receiver: ((event: { data: string }) => void) | null = null
  const post = vi.fn()
  const close = vi.fn()
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      set onmessage(handler: typeof receiver) {
        receiver = handler
      }
      postMessage = post
      close = close
    },
  )
  const send = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ success: false, error: { message: 'Try again', code: 'AUTH' } }, { status: 401 }),
    )
    .mockResolvedValueOnce(Response.json({ success: true, data: { me: { id: 'member' } } }))
    .mockResolvedValueOnce(Response.json({ success: true, data: {} }))
    .mockResolvedValueOnce(Response.json({ success: true, data: { me: null } }))
  vi.stubGlobal('fetch', send)
  const stop = watchSession(refresh)
  try {
    await expect(api.logout()).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
    await api.demo('sample_tara')
    await api.edit({ headline: 'Never put profile data in an event' })
    await api.logout()
    expect(post.mock.calls).toEqual([['refresh'], ['refresh']])
    const emit = (data: string) => receiver?.({ data })
    emit('unrecognized')
    expect(refresh).not.toHaveBeenCalled()
    emit('refresh')
    expect(refresh).toHaveBeenCalledTimes(1)
  } finally {
    stop()
  }
  expect(close).toHaveBeenCalledTimes(1)
  expect(receiver).toBeNull()
})
it('retains focus-based refresh when channel construction or posting fails', async () => {
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      constructor() {
        throw new Error('Unavailable')
      }
    },
  )
  watchSession(vi.fn())()
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      postMessage() {
        throw new Error('Unavailable')
      }
      close() {}
    },
  )
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ success: true, data: { me: null } })))
  const stop = watchSession(vi.fn())
  try {
    await expect(api.logout()).resolves.toMatchObject({ me: null })
  } finally {
    stop()
  }
})
