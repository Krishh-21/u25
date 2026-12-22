import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ArrowUpRight } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import type { SocialBadge, SocialConnection, SocialMethod, SocialProvider } from '../../../shared/contracts.ts'
import { accountUrl, audience, checkedOn, googleLinks, providerNames, rechecked, shownBadges } from '../lib/social.ts'
import { useData, useMe, useStore } from '../lib/store.tsx'
import { Button, Dialog, Form, Switch } from './ui.tsx'

/** Always beside the platform’s name, so it has no words of its own. */
export function PlatformIcon({ provider, className = '' }: { provider: SocialProvider, className?: string }) {
  return (
    <span className={`platform ${provider} ${className}`} aria-hidden>
      {provider === 'instagram'
        ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="4" y="4" width="16" height="16" rx="5" /><circle cx="12" cy="12" r="3.75" /><circle cx="16.4" cy="7.6" r="1.1" fill="currentColor" stroke="none" />
          </svg>
        )
        : <svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 6.9v10.2c0 .6.7 1 1.2.7l8-5.1c.5-.3.5-1 0-1.4l-8-5.1c-.5-.3-1.2 0-1.2.7Z" /></svg>}
    </span>
  )
}

export const PracticeTag = () => <span className="practice-tag">Practice</span>

export function Outside({ href, children }: { href: string, children: ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children} <ArrowUpRight aria-hidden /><span className="sr"> (opens in a new tab)</span></a>
}

export const noun = (provider: SocialProvider) => provider === 'youtube' ? 'channel' : 'account'

/** What a link shows, and what it doesn’t. The same words everywhere. */
export const linkScope = 'More than one person can manage an account, so this isn’t proof of identity, an endorsement or a promise about payment.'
export const countScope = 'Follower and subscriber counts show only when the platform gives one.'

export const whoSees = (c: SocialConnection, published: boolean) =>
  !c.visible ? 'Only you can see it.' : published ? 'Anyone who opens your profile can see it.' : 'It’ll show once you publish your profile.'

const GUEST_POLL_MS = 8000
/** Far less than a timer can hold, and often enough to notice a clock that moved while this computer slept. */
const LONGEST_WAIT_MS = 60 * 60_000

/** Draws again when the next badge runs out. Needs nothing from the service. */
function useExpiry(badges: SocialBadge[]) {
  const [woken, setWoken] = useState(0)
  const next = Math.min(...badges.map(b => Date.parse(b.expiresAt)).filter(Number.isFinite))
  useEffect(() => {
    if (next === Infinity) return
    const wake = () => setWoken(n => n + 1)
    const timer = setTimeout(wake, Math.min(Math.max(next - Date.now(), 0) + 1, LONGEST_WAIT_MS))
    document.addEventListener('visibilitychange', wake)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [next, woken])
}

/**
 * Members are kept current everywhere. Guests aren’t, so an open profile looks after itself. False until the service
 * has answered since they got here, because what this tab remembers may have been hidden meanwhile.
 */
function useCurrent() {
  const { me } = useData()
  const { opening, poll, refresh } = useStore()
  const guest = !me
  const [current, setCurrent] = useState(() => !guest || opening())
  const [asks] = useState(() => !current)
  useEffect(() => {
    if (!guest) return
    let visit = 0
    const settle = async (answer: Promise<boolean>) => {
      const mine = visit
      if (await answer && mine === visit) setCurrent(true)
    }
    if (asks) void settle(refresh())
    const timer = setInterval(() => void settle(poll()), GUEST_POLL_MS)
    // The browser can bring back the whole page as it was. This has to be gone before anyone sees it.
    const restored = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      visit++
      flushSync(() => setCurrent(false))
      void settle(refresh())
    }
    window.addEventListener('pageshow', restored)
    return () => {
      visit = -1
      clearInterval(timer)
      window.removeEventListener('pageshow', restored)
    }
  }, [asks, guest, poll, refresh])
  return current
}

/** Give it the profile as its key, so each visit starts by checking. */
export function SocialBadges({ badges }: { badges: SocialBadge[] | undefined }) {
  const { social } = useData()
  const current = useCurrent()
  const shown = shownBadges(badges, !!social?.practice)
  useExpiry(shown)
  // Keeps the room they’d take, so the page below doesn’t jump when they’re confirmed.
  if (!current && shown.length) return <div className="social-badges" style={{ minHeight: shown.length * 48 - 4 }} />
  if (!shown.length) return null
  return (
    <ul className="social-badges" aria-label="Linked social accounts">
      {shown.map(b => {
        const name = providerNames[b.provider]
        const url = b.practice ? undefined : accountUrl(b.provider, b.url)
        const size = audience(b)
        return (
          <li key={b.provider}>
            <details className="checked-more">
              <summary><PlatformIcon provider={b.provider} /><span className="sr">{name} </span><b>{b.label}</b>{b.practice && <>{' '}<PracticeTag /></>}</summary>
              {b.practice
                ? <p>A made-up account, added on {checkedOn(b.checkedAt)} to try this out. Nothing was checked with {name}.</p>
                : <p>This member showed they had access on {checkedOn(b.checkedAt)}{size && `, when ${name} reported ${size}`}. {linkScope}</p>}
              {url && <p><Outside href={url}>Open on {name}</Outside></p>}
            </details>
          </li>
        )
      })}
    </ul>
  )
}

const methodNames: Record<SocialMethod, string> = { dm: 'by message', instagram: 'with Instagram login', youtube: 'with Google' }

/** Leaving Featfolk’s records and leaving the platform’s are two different things. */
export function AlsoRemove({ c }: { c: SocialConnection }) {
  if (c.practice) return <p>It’s a made-up account, so there’s nothing to remove anywhere else.</p>
  if (c.method === 'dm') return <p>The message you sent stays in your Instagram chat until you delete it there.</p>
  if (c.method === 'instagram') return <p>You can also remove Featfolk inside Instagram. Open Settings, then Website permissions, then Apps and websites.</p>
  return <p>We’ll ask Google to end Featfolk’s access straight away. You can check in your <Outside href={googleLinks.permissions}>Google account permissions</Outside>.</p>
}

function DisconnectDialog({ c, onClose, onDone }: { c: SocialConnection, onClose: () => void, onDone: () => void }) {
  const { run } = useStore()
  const submit = async () => {
    const result = await run(() => api.disconnectSocial(c.id), `${c.label} disconnected`)
    if (!result.ok) return result.message
    onDone()
    return null
  }
  return (
    <Dialog title={`Disconnect ${c.label}?`} onClose={onClose}>
      <p>This deletes the link from Featfolk, so it comes off your profile too. Your {providerNames[c.provider]} {noun(c.provider)} isn’t changed.</p>
      <AlsoRemove c={c} />
      <Form onSubmit={submit}>
        {busy => (
          <div className="row">
            <Button type="submit" className="danger" busy={busy}>Disconnect</Button>
            <Button look="quiet" disabled={busy} onClick={onClose}>Keep it</Button>
          </div>
        )}
      </Form>
    </Dialog>
  )
}

type Lost = { id: string, label: string, gone: boolean }

/** Everything the member has linked, with who can see it and how to undo it. */
export function Connections({ onLost }: { /** Told before a lost link leaves the list, for a page that shows this only while there’s something in it. */ onLost?: (lost: boolean) => void }) {
  const me = useMe()
  const { connections = [] } = useData()
  const { failure, refresh, run, say } = useStore()
  const box = useRef<HTMLDivElement>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const going = connections.find(c => c.id === leaving)
  const [checking, setChecking] = useState<string[]>([])
  const [retrying, setRetrying] = useState(false)
  /** The last link that turned out to have changed somewhere else. */
  const [lost, setLost] = useState<Lost | null>(null)
  const listed = !!lost && connections.some(c => c.id === lost.id)
  // Any refresh that gets through settles this, not only the one asked for here.
  const unsure = listed && !!failure
  const ended = !!lost?.gone && !listed

  const mark = (next: Lost | null) => {
    setLost(next)
    onLost?.(!!next)
  }
  const show = async (c: SocialConnection, on: boolean) => {
    // Still being checked, so asking again adds nothing. Hiding is never held back.
    if (on && checking.includes(c.id)) return
    mark(null)
    if (on) setChecking(ids => [...ids, c.id])
    const result = await run(() => api.showSocial(c.id, on))
    if (on) setChecking(ids => ids.filter(id => id !== c.id))
    if (result.ok || !result.message) return
    const gone = result.status === 404 || result.code === 'SOCIAL_EXPIRED'
    if (gone) mark({ id: c.id, label: c.label, gone })
    const sure = gone || result.status === 409 ? await refresh() : true
    if (gone) return
    if (sure) say(result.message, true)
    else mark({ id: c.id, label: c.label, gone })
  }
  const retry = async () => {
    setRetrying(true)
    await refresh()
    setRetrying(false)
  }
  // The switch or button that had focus may have gone with the row, so focus needs somewhere to land.
  useEffect(() => {
    if (lost && !unsure && document.activeElement === document.body) box.current?.focus({ preventScroll: true })
  }, [lost, unsure, ended])
  return (
    <div className="connections" ref={box} tabIndex={-1} role="group" aria-label="Your linked accounts">
      {unsure && (
        <div className="note stack" role="alert">
          <p>We couldn’t check {lost?.label} again, so what you see here may be out of date.</p>
          <Button look="line" className="small" busy={retrying} onClick={retry}>Check again</Button>
        </div>
      )}
      <p role="status" className={ended ? 'note' : 'sr'}>{ended && `${lost.label} is no longer connected. Connect it again if you want to show it.`}</p>
      {!connections.length && !ended && <p className="note">Nothing connected. It’s optional, and you choose who sees it.</p>}
      <ul>
        {connections.map(c => {
          const url = c.practice ? undefined : accountUrl(c.provider, c.url)
          return (
            <li key={c.id}>
              <PlatformIcon provider={c.provider} />
              <div className="connection-name">
                <p><b>{c.label}</b> {c.practice && <PracticeTag />}</p>
                <p className="meta">
                  {[providerNames[c.provider], audience(c)].filter(Boolean).join(', ')}.{' '}
                  {c.practice ? 'Added' : 'Checked'} {methodNames[c.method]} on {checkedOn(c.checkedAt)}. Lasts until {checkedOn(c.expiresAt)}.
                </p>
                {c.provider === 'instagram' && !c.practice && <p className="meta">Changed your username? Disconnect this one, then do a fresh check.</p>}
                {!c.visible && rechecked(c) && (
                  <p className="meta" role="status">
                    {checking.includes(c.id) ? 'Checking that you still have access.'
                      : c.provider === 'youtube' ? 'Before showing it, we check with Google that you still manage this channel. If not, the link is deleted.'
                        : 'Before showing it, we check that Instagram still gives this username for it. If not, the link is deleted.'}
                  </p>
                )}
                {url && <p className="meta"><Outside href={url}>Open on {providerNames[c.provider]}</Outside></p>}
              </div>
              <Switch label={`Show ${c.label} on my profile`} note={whoSees(c, me.published)} checked={c.visible} onChange={on => void show(c, on)} />
              <Button look="line" className="small" aria-label={`Disconnect ${c.label}`} onClick={() => setLeaving(c.id)}>Disconnect</Button>
            </li>
          )
        })}
      </ul>
      {going && (
        <DisconnectDialog
          c={going} onClose={() => setLeaving(null)}
          onDone={() => {
            setLeaving(null)
            mark(null)
            // The button that opened this is gone too, so focus needs somewhere to land.
            setTimeout(() => box.current?.focus())
          }}
        />
      )}
    </div>
  )
}
