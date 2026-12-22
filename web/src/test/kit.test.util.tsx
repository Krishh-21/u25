import '@testing-library/jest-dom/vitest'
import { cleanup, configure, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, vi } from 'vitest'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import type { AccountExport, RecoveryResult, Snapshot, SocialPending } from '../../../shared/contracts.ts'
import { App } from '../App.tsx'
import { snapshot } from './fixtures.test.util.ts'

export * from './fixtures.test.util.ts'

// Whole journeys through the real app. The one second default runs out on a busy machine.
configure({ asyncUtilTimeout: 5000 })
vi.setConfig({ testTimeout: 30_000 })

type Call = { route: string, body: unknown }
type Reply = Partial<Snapshot> | { url: string } | RecoveryResult | AccountExport | { requested: true } | { changed: true } | SocialPending | null | Failure
class Failure {
  status: number
  code: string
  message: string
  constructor(status: number, code: string, message: string) {
    this.status = status
    this.code = code
    this.message = message
  }
}
export const fail = (status: number, code: string, message: string) => new Failure(status, code, message)

/** An in-memory stand-in for the HTTP service. The real shared client runs on top of it. */
export const server = {
  state: snapshot(),
  /** The unfinished social check this browser session would get back. */
  pending: null as SocialPending | null,
  calls: [] as Call[],
  handlers: new Map<string, (body: never) => Reply | Promise<Reply>>(),
  on<T = unknown>(route: string, reply: (body: T) => Reply | Promise<Reply>) {
    this.handlers.set(route, reply as (body: never) => Reply | Promise<Reply>)
  },
  sent<T = Record<string, unknown>>(route: string) {
    return this.calls.filter(c => c.route === route).map(c => c.body as T)
  },
}

function envelope(reply: Reply) {
  if (reply instanceof Failure) {
    return Response.json({ success: false, error: { code: reply.code, message: reply.message } }, { status: reply.status })
  }
  if (!reply || 'kind' in reply) return Response.json({ success: true, data: reply })
  if ('url' in reply || 'code' in reply || 'exportedAt' in reply || 'requested' in reply || 'changed' in reply) return Response.json({ success: true, data: reply })
  server.state = { ...server.state, ...reply }
  return Response.json({ success: true, data: server.state })
}

beforeEach(() => {
  server.calls = []
  server.handlers.clear()
  server.state = snapshot()
  server.pending = null
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const route = `${init.method ?? 'GET'} ${decodeURIComponent(String(url).replace('/api/v1/', ''))}`
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body
    server.calls.push({ route, body })
    const handler = server.handlers.get(route)
    if (handler) return envelope(await handler(body as never))
    return envelope(route === 'POST me/social/pending' ? server.pending : {})
  })
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {},
  }))
  window.scrollTo = () => {}
  Element.prototype.scrollIntoView = () => {}
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () {
    if (!this.open) return
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

export function open(path: string, state: Partial<Snapshot> = {}) {
  server.state = snapshot(state)
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] })
  const view = render(<RouterProvider router={router} />)
  return { ...view, router, user: userEvent.setup(), at: () => router.state.location.pathname + router.state.location.search }
}
