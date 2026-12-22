import { createContext, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { api, ApiError, expectMember, watchSession } from '../../../shared/api.ts'
import type { Profile, Snapshot } from '../../../shared/contracts.ts'

export type Outcome = { ok: true, data: Snapshot } | { ok: false, message: string, status: number, code: string }
export type Answer<T> = { ok: true, data: T } | { ok: false, message: string, code?: string }
export type Toast = { id: number, text: string, bad: boolean }
type Store = {
  data: Snapshot | null
  failure: string | null
  toasts: Toast[]
  /** Where a page that needs a member should send someone whose account has just ended, instead of to login. */
  exit: string | null
  /** Goes up each time someone signs in here. Signing out doesn’t count. */
  arrivals: number
  /** Reads the newest state. True once an answer at least that new is on screen. */
  refresh: () => Promise<boolean>
  /** A quiet refresh for a page that keeps itself current. Skips a turn in a hidden tab, or while an answer is on its way. */
  poll: () => Promise<boolean>
  /** Whether this render is the one the first snapshot arrived in, so nothing on screen is older than the page itself. */
  opening: () => boolean
  /** Applies a change and returns the outcome, for forms that show their own error. */
  run: (task: () => Promise<Snapshot>, done?: string, exit?: string) => Promise<Outcome>
  /** Applies a change and announces a failure, for single buttons. */
  act: (task: () => Promise<Snapshot>, done?: string) => Promise<boolean>
  /**
   * For calls whose answer is not a snapshot, such as a one-time code or an upload. The answer is dropped, with an empty
   * message, if the account changed meanwhile. `throughSignOut` is for a reset that ends the session it was sent from.
   */
  ask: <T>(task: () => Promise<T>, throughSignOut?: boolean) => Promise<Answer<T>>
  say: (text: string, bad?: boolean) => void
}

const StoreContext = createContext<Store | null>(null)
const POLL_MS = 20_000
/** A read that takes longer than this is treated as lost, so it can’t hold up the next one. */
const LOST_MS = 30_000
export const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : 'We couldn’t reach Featfolk. Check your connection and try again.'
/** Another tab may have changed the project or signed someone else in, or the operator may have published new terms. */
const outdated = (error: unknown) => error instanceof ApiError
  && (error.status === 409 || error.status === 401 || error.code === 'TERMS_CHANGED' || error.code === 'TERMS_REQUIRED')

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Snapshot | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [exit, setExit] = useState<string | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  /** Goes up as each change starts and again as it ends, so it is odd while one is on its way. */
  const changes = useRef(0)
  const toastId = useRef(0)
  const reads = useRef({ sent: 0, shown: 0, open: false, at: 0 })
  const first = useRef(true)
  const [arrivals, setArrivals] = useState(0)
  /** Counts every change of account, and separately those where someone signed in. */
  const turns = useRef({ all: 0, arrivals: 0 })
  /** Who the newest snapshot belongs to. Undefined until the first one arrives. */
  const actor = useRef<string | null>(undefined)

  const say = useCallback((text: string, bad = false) => {
    const id = ++toastId.current
    setToasts(list => [...list.slice(-2), { id, text, bad }])
    setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), bad ? 7000 : 4000)
  }, [])

  const apply = useCallback((next: Snapshot) => {
    const who = next.me?.id ?? null
    // Notices can name people and projects, so they never carry over to the next account.
    if (actor.current !== who) {
      setToasts([])
      turns.current.all++
      if (who) setArrivals(++turns.current.arrivals)
    }
    if (who) setExit(null)
    actor.current = who
    setData(next)
  }, [])

  const refresh = useCallback(async () => {
    const seen = changes.current
    const read = ++reads.current.sent
    reads.current.open = true
    reads.current.at = Date.now()
    // Reads can overlap and finish out of order. One that a newer read has overtaken has nothing left to say.
    const overtaken = () => read < reads.current.shown
    try {
      const next = await api.state()
      if (overtaken()) return true
      reads.current.shown = read
      // A slower read must never overwrite the result of a newer change.
      const current = seen === changes.current
      if (current) apply(next)
      setFailure(null)
      return current
    } catch (error) {
      if (overtaken()) return true
      setFailure(errorText(error))
      return false
    } finally {
      if (read === reads.current.sent) reads.current.open = false
    }
  }, [apply])

  const poll = useCallback(async () => {
    const { open, at } = reads.current
    const waiting = open && Date.now() - at < LOST_MS || changes.current % 2 === 1
    return document.visibilityState === 'visible' && !waiting && await refresh()
  }, [refresh])

  const opening = useCallback(() => first.current, [])
  // Runs after the pages that this snapshot brought in have rendered.
  useEffect(() => { if (data) first.current = false }, [data])

  const run = useCallback((task: () => Promise<Snapshot>, done?: string, exitTo?: string) => {
    const asked = actor.current
    const dropped: Outcome = { ok: false, message: '', status: 0, code: '' }
    const attempt = async (): Promise<Outcome> => {
      // The account changed while this waited its turn. It must not go out under the new one.
      if (actor.current !== asked) return dropped
      changes.current++
      const turn = turns.current.all
      try {
        const next = await task()
        if (turns.current.all === turn) apply(next)
        else {
          // The account changed on the way. Only the service knows who is here now. A read may simply have noticed this same
          // login or logout first, and then it still counts.
          await refresh()
          if (actor.current !== (next.me?.id ?? null)) return dropped
        }
        // In the same render as the new state, so a private page never gets to answer with its login redirect.
        if (exitTo) setExit(exitTo)
        if (done) say(done)
        return { ok: true, data: next }
      } catch (error) {
        if (outdated(error)) await refresh()
        if (actor.current !== asked) return dropped
        const { status, code } = error instanceof ApiError ? error : { status: 0, code: '' }
        return { ok: false, message: errorText(error), status, code }
      } finally {
        changes.current++
      }
    }
    const result = queue.current.then(attempt)
    queue.current = result
    return result
  }, [apply, refresh, say])

  const ask = useCallback(async <T,>(task: () => Promise<T>, throughSignOut = false): Promise<Answer<T>> => {
    const count = () => throughSignOut ? turns.current.arrivals : turns.current.all
    const asked = count()
    const dropped = { ok: false, message: '' } as const
    try {
      const data = await task()
      return count() === asked ? { ok: true, data } : dropped
    } catch (error) {
      if (outdated(error)) await refresh()
      return count() === asked ? { ok: false, message: errorText(error), code: error instanceof ApiError ? error.code : '' } : dropped
    }
  }, [refresh])

  const act = useCallback(async (task: () => Promise<Snapshot>, done?: string) => {
    const result = await run(task, done)
    if (!result.ok && result.message) say(result.message, true)
    return result.ok
  }, [run, say])

  useEffect(() => { void refresh() }, [refresh])

  // Another tab signed someone in or out. Hidden and guest tabs have to hear about it too, since nothing else may wake them.
  useEffect(() => watchSession(() => {
    void refresh()
    // A change still on its way makes that read too old to use, and may itself answer for the last account.
    if (changes.current % 2) void queue.current.then(refresh)
  }), [refresh])

  const memberId = data?.me?.id ?? null
  // The transport names this account on every write, and the service refuses it if someone else is signed in by then.
  useLayoutEffect(() => { expectMember(memberId) }, [memberId])

  const member = memberId !== null
  useEffect(() => {
    const check = () => { if (document.visibilityState === 'visible') void refresh() }
    const timer = member ? setInterval(check, POLL_MS) : undefined
    // Going back can restore a whole page from memory, as it was before checkout or before someone logged out.
    const restored = (e: PageTransitionEvent) => { if (e.persisted) void refresh() }
    window.addEventListener('focus', check)
    window.addEventListener('pageshow', restored)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('pageshow', restored)
      document.removeEventListener('visibilitychange', check)
    }
  }, [member, refresh])

  const store = useMemo(() => ({ data, failure, toasts, exit, arrivals, refresh, poll, opening, run, act, ask, say }), [data, failure, toasts, exit, arrivals, refresh, poll, opening, run, act, ask, say])
  return <StoreContext value={store}>{children}</StoreContext>
}

export function useStore() {
  const store = use(StoreContext)
  if (!store) throw new Error('useStore needs a StoreProvider')
  return store
}

/** For pages, which only render once the first snapshot has arrived. */
export function useData(): Snapshot {
  const { data } = useStore()
  if (!data) throw new Error('No snapshot yet')
  return data
}

/** Who runs this copy and how. Undefined on a local demo or pilot. */
export const useSite = () => useData().site

/** For pages behind sign-in. */
export function useMe(): Profile {
  const { me } = useData()
  if (!me) throw new Error('This page needs a member')
  return me
}
