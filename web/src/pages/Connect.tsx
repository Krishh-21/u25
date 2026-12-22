import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import type { SocialPending, SocialReview } from '../../../shared/contracts.ts'
import { ChannelStep, CodeStep, ConnectContext, EndedStep, GuestStep, Hub, InstagramStep, LinkedStep, NameStep, ReviewStep, YouTubeStep } from '../components/connect.tsx'
import type { Flash } from '../components/connect.tsx'
import { explain, providerOf, returned, stepFor, stepOf, stepPath } from '../lib/social.ts'
import type { Step } from '../lib/social.ts'
import { useData, useStore } from '../lib/store.tsx'

/** How long to leave it before asking again, when this clock says a check is over and the service says it isn’t. */
const RECHECK_MS = 20_000
const needsPending = (step: Step) => step === 'code' || step === 'choose' || step === 'review'

/**
 * The unfinished check for this browser session. It lives in memory only. The newest answer wins, so a slow read can
 * never bring back a code that has since been replaced or cancelled.
 */
function usePending() {
  const { ask } = useStore()
  const turn = useRef(0)
  const [pending, setPending] = useState<SocialPending | null>(null)
  const put = useCallback((next: SocialPending | null) => {
    turn.current++
    setPending(next)
  }, [])
  const read = useCallback(async () => {
    const mine = ++turn.current
    const result = await ask(api.pendingSocial)
    if (mine !== turn.current) return null
    if (result.ok) setPending(result.data)
    return result
  }, [ask])
  return { pending, put, read }
}

export default function Connect() {
  const { me, social, connections = [], termsAccepted } = useData()
  const { run } = useStore()
  const navigate = useNavigate()
  const { key, search } = useLocation()
  // The router commits a move a moment after it’s asked to. The next step shows at once, so nothing flashes in between.
  const [ahead, setAhead] = useState<Step | null>(null)
  const [seenKey, setSeenKey] = useState(key)
  if (seenKey !== key) {
    setSeenKey(key)
    setAhead(null)
  }
  const step = seenKey === key && ahead !== null ? ahead : stepOf(search)
  // Read once. The address is cleaned straight away, and it only ever picks a message.
  const [arrived] = useState(() => ({ step, result: returned(search) }))
  const { pending, put, read } = usePending()
  const [ended, setEnded] = useState<SocialPending | null>(null)
  const [flash, setFlash] = useState<Flash | null>(arrived.result && { result: arrived.result })
  const [name, setName] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ id: string, choice: number } | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  if (step && flash) setFlash(null)

  const enabled = !!me && !!social && termsAccepted !== false
  const waiting = enabled && !loaded

  const go = useCallback((to: Step, replace = false) => {
    setAhead(to)
    void navigate(stepPath(to), { replace })
  }, [navigate])
  /** Whatever ended before is forgotten as soon as there’s something newer. */
  const begin = useCallback((next: SocialPending | null) => {
    setEnded(null)
    put(next)
  }, [put])

  /** Finds out what this session left unfinished, and carries on with it. */
  const arrive = useCallback(async (stopped: () => boolean) => {
    const found = await read()
    if (!found || stopped()) return
    const left = found.ok ? found.data : null
    const resume = left && (!arrived.step || needsPending(arrived.step)) && (!arrived.result || arrived.result === 'review')
    if (resume) go(stepFor(left), true)
    setFailed(!found.ok)
    setLoaded(true)
  }, [arrived, go, read])
  useEffect(() => {
    if (!enabled) return
    let over = false
    void arrive(() => over)
    return () => { over = true }
  }, [enabled, arrive])

  const dirty = new URLSearchParams(search).has('result')
  useEffect(() => { if (dirty) void navigate(stepPath(stepOf(search)), { replace: true }) }, [dirty, navigate, search])

  const lapse = useCallback((gone: SocialPending) => {
    setEnded(gone)
    put(null)
  }, [put])
  /** Asks again. Only the service can say that a check is over. */
  const recheck = useCallback(async (known: SocialPending) => {
    const found = await read()
    if (found?.ok && !found.data) setEnded(known)
  }, [read])

  useEffect(() => {
    if (!pending) return
    const left = Date.parse(pending.expiresAt) - Date.now()
    const timer = setTimeout(() => void recheck(pending), left > 0 ? left + 500 : RECHECK_MS)
    return () => clearTimeout(timer)
  }, [pending, recheck])

  // They may be coming back from Instagram, where the message was sent.
  const asked = useRef(0)
  useEffect(() => {
    if (!pending) return
    const back = () => {
      if (document.visibilityState !== 'visible' || Date.now() - asked.current < 2000) return
      asked.current = Date.now()
      void recheck(pending)
    }
    window.addEventListener('focus', back)
    window.addEventListener('pageshow', back)
    document.addEventListener('visibilitychange', back)
    return () => {
      window.removeEventListener('focus', back)
      window.removeEventListener('pageshow', back)
      document.removeEventListener('visibilitychange', back)
    }
  }, [pending, recheck])

  const finish = async (review: SocialReview, choice: number, visible: boolean) => {
    const result = await run(() => api.connectSocial(review.id, choice, visible))
    if (!result.ok) {
      if (result.code !== 'SOCIAL_EXPIRED') return result.message && explain(result)
      lapse(review)
      return null
    }
    go('', true)
    begin(null)
    setFlash({ done: providerOf(review) })
    return null
  }
  const cancel = async (attempt: SocialPending) => {
    const result = await run(() => api.cancelSocial(attempt.id), 'Check cancelled')
    if (!result.ok && result.code !== 'SOCIAL_EXPIRED') return result.message && explain(result)
    go(providerOf(attempt), true)
    begin(null)
    return null
  }

  const linked = (provider: 'instagram' | 'youtube') => connections.find(c => c.provider === provider)
  const review = pending?.kind === 'review' ? pending : null
  const many = !!review && review.choices.length > 1
  const choice = review && (many ? picked?.id === review.id ? picked.choice : null : 0)
  const typed = name ?? (pending?.kind === 'dm' ? pending.handle : ended?.kind === 'dm' ? ended.handle : '')

  const [shown, screen] = ((): [string, ReactNode] => {
    if (!me && step && step !== 'choose' && step !== 'review') return [step, <GuestStep key={step} step={step} />]
    if (step === 'youtube' || step === 'instagram' || step === 'dm') {
      const c = linked(step === 'youtube' ? 'youtube' : 'instagram')
      if (c) return ['linked', <LinkedStep key="linked" c={c} />]
      if (step === 'youtube') return [step, <YouTubeStep key={step} />]
      if (step === 'instagram') return [step, <InstagramStep key={step} />]
    }
    if (step === 'code' && pending?.kind === 'dm') return ['code', <CodeStep key={'code' + pending.id} dm={pending} />]
    if (needsPending(step) && review) {
      if (choice === null || step === 'choose' && many) {
        return ['choose', <ChannelStep key="choose" review={review} choice={choice} onPick={n => setPicked({ id: review.id, choice: n })} />]
      }
      return ['review', <ReviewStep key={'review' + review.id} review={review} choice={choice} onConnect={visible => finish(review, choice, visible)} />]
    }
    if (needsPending(step) && ended) {
      const c = linked(providerOf(ended))
      return c ? ['linked', <LinkedStep key="linked" c={c} />] : ['ended', <EndedStep key="ended" ended={ended} />]
    }
    if (step === 'code' || step === 'dm') return ['dm', <NameStep key="dm" typed={typed} onType={setName} />]
    const lost: Flash | null = flash && 'result' in flash && flash.result === 'review' ? { result: 'lost' } : flash
    return [lost && 'done' in lost ? 'done' : 'hub', <Hub key="hub" flash={lost} pending={pending} />]
  })()

  // Each step replaces the last without a new page, so its heading takes focus. Not on the very first one, unless
  // there was a wait to get there and nobody has moved on since.
  const last = useRef<string | null>(null)
  const [waited] = useState(waiting)
  useLayoutEffect(() => {
    if (waiting || last.current === shown) return
    const start = last.current === null
    last.current = shown
    const here = document.activeElement
    if (start && !(waited && (here === document.body || here?.id === 'main'))) return
    document.getElementById('connect-title')?.focus({ preventScroll: true })
  }, [shown, waited, waiting])

  if (waiting) return <p role="status" className="page-wait"><span className="sr">Loading</span></p>
  return (
    <ConnectContext value={{ go, put: begin, lapse, cancel, retry: failed ? () => { setLoaded(false); void arrive(() => false) } : null }}>
      {screen}
    </ConnectContext>
  )
}
