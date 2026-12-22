import { afterEach, expect, it, vi } from 'vitest'
import { rehearsalInbox } from './rehearsal-inbox.ts'
afterEach(() => vi.useRealTimers())

it('limits the interactive rehearsal inbox to disposable example addresses and expires one-use codes', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  const inbox = rehearsalInbox()
  const email = 'creator@example.test'
  const item = { id: 'message', email, kind: 'signup' as const, code: '12345678' }
  await expect(inbox.send({ ...item, email: 'local@example.org' })).rejects.toThrow(/example.test/)
  await inbox.send(item)
  expect(inbox.take('other@example.test')).toBeUndefined()
  expect(inbox.take(email)).toBe(item.code)
  expect(inbox.take(email)).toBeUndefined()
  await inbox.send(item)
  vi.advanceTimersByTime(601000)
  expect(inbox.take(email)).toBeUndefined()
  await inbox.send({ ...item, kind: 'closed', code: undefined })
  expect(inbox.take(email)).toBeUndefined()
})
