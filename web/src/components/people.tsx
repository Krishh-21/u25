import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useLocation, useNavigate, useViewTransitionState } from 'react-router-dom'
import * as m from 'motion/react-m'
import { Bookmark } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import type { Brief, Collab, Profile } from '../../../shared/contracts.ts'
import { perspective, statusLine } from '../lib/collab.ts'
import { ago, count, day, first, money, place, reward, withNext } from '../lib/format.ts'
import { useT } from '../lib/language.tsx'
import { springs } from '../lib/motion.ts'
import { useData, useStore } from '../lib/store.tsx'
import { CheckedMark } from './trust.tsx'

const tints = ['#a9c8f2', '#f5d565', '#b9d67a', '#f6b3c4', '#f59a5b']
export const nameOf = (p: Profile | undefined) => !p ? 'This member' : p.role === 'brand' ? p.name : first(p.name)

/** Members' own photos have a smaller copy, enough for a phone or a thumbnail. */
const smaller = (src: string) => /^\/api\/v1\/media\/\w+$/.test(src) ? src + '?size=small' : src
const onPhone = () => matchMedia('(max-width: 820px)').matches

/** A photo that falls back to a lettered colour plate when there is no image, or it fails. */
export function Pic({ src, alt, seed, className = '', style, eager, size }: {
  src: string, alt: string, seed: string, className?: string, style?: CSSProperties, eager?: boolean
  /** Follows the screen unless it’s always a thumbnail, or always worth every detail. */
  size?: 'small' | 'full'
}) {
  const [failed, setFailed] = useState('')
  if (src && failed !== src) {
    const small = size ? size === 'small' : onPhone()
    return <img src={small ? smaller(src) : src} alt={alt} className={className} style={style} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : undefined} onError={() => setFailed(src)} />
  }
  const tint = tints[[...seed].reduce((sum, c) => sum + c.charCodeAt(0), 0) % tints.length]
  return (
    <span className={`plate ${className}`} style={{ ...style, '--tint': tint } as CSSProperties} role={alt ? 'img' : undefined} aria-label={alt || undefined}>
      <span aria-hidden>{seed.trim()[0]?.toUpperCase()}</span>
    </span>
  )
}

export function Face({ p, className = '' }: { p: Profile | undefined, className?: string }) {
  return <Pic src={p?.avatar ?? ''} alt="" seed={p?.name ?? '?'} size="small" className={`face ${className}`} />
}

/** Sample accounts are shared, so anything written to one can be read by whoever opens it next. */
export function SampleNotice({ people }: { people: (Profile | undefined)[] }) {
  const shared = people.filter(p => p?.demo).map(nameOf)
  if (!shared.length) return null
  const many = shared.length > 1
  return (
    <p className="hint sample-notice">
      {shared.join(' and ')} {many ? 'are shared sample accounts' : 'is a shared sample account'}. Anyone using {many ? 'them' : 'it'} can read this conversation.
    </p>
  )
}

export function SaveButton({ id, name, shortlist = false, className = '' }: { id: string, name: string, shortlist?: boolean, className?: string }) {
  const { me, saved } = useData()
  const { act } = useStore()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [busy, setBusy] = useState(false)
  const [pressed, setPressed] = useState(false)
  if (me?.id === id) return null
  const on = saved.includes(id)
  const label = shortlist
    ? on ? `Remove ${name} from shortlist` : `Shortlist ${name}`
    : on ? `Remove ${name} from saved` : `Save ${name}`
  const toggle = async () => {
    if (!me) return navigate(withNext('/join', pathname + search))
    setBusy(true)
    setPressed(true)
    await act(() => api.save(id, !on))
    setBusy(false)
  }
  return (
    <button type="button" className={`icon-btn save ${on ? 'on' : ''} ${className}`} aria-label={label} title={label} aria-busy={busy || undefined} disabled={busy} onClick={toggle}>
      <m.span key={String(on)} initial={on && pressed ? { scale: 0.6 } : false} animate={{ scale: 1 }} transition={springs.bouncy}>
        <Bookmark aria-hidden fill={on ? 'currentColor' : 'none'} />
      </m.span>
    </button>
  )
}

export function PersonTile({ p, level = 2, eager }: { p: Profile, level?: 2 | 3, eager?: boolean }) {
  const Heading = level === 2 ? 'h2' : 'h3'
  const to = `/p/${p.handle}`
  const moving = useViewTransitionState(to)
  const peek = p.portfolio.find(w => w.image)?.image
  return (
    <li className="tile">
      <div className="tile-pic">
        <Pic src={p.avatar} alt="" seed={p.name} eager={eager} style={moving ? { viewTransitionName: 'portrait' } : undefined} />
        {peek && p.avatar && <img className="peek" src={smaller(peek)} alt="" loading="lazy" />}
        <SaveButton id={p.id} name={p.name} />
      </div>
      <Heading><Link to={to} viewTransition className="cover">{p.name}</Link></Heading>
      <p>{p.headline}</p>
      {p.checked && <p className="tile-check"><CheckedMark /></p>}
      <p className="meta">
        {[p.categories[0], place(p)].filter(Boolean).join(', ')}
        {p.startingFee > 0 && <span>From {money(p.startingFee, p.currency)}</span>}
      </p>
    </li>
  )
}

export function BriefRow({ b, level = 2 }: { b: Brief, level?: 2 | 3 }) {
  const { me, profiles } = useData()
  const owner = profiles.find(p => p.id === b.ownerId)
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <li className="brief-row">
      <Pic src={b.image} alt="" seed={b.title} />
      <div className="brief-main">
        <Heading><Link to={`/briefs/${b.id}`} className="cover">{b.title}</Link></Heading>
        <p>{owner?.name ?? 'A member'}, {[b.location, b.remote && 'Remote'].filter(Boolean).join(' / ')}</p>
      </div>
      <p className="brief-reward">{reward(b.terms)}</p>
      <p className="brief-when">
        {b.open ? <>Apply by {day(b.deadline)}</> : 'Closed'}
        {b.ownerId === me?.id && <span>{count(b.applicants, 'applicant')}</span>}
      </p>
      {b.ownerId !== me?.id && <SaveButton id={b.id} name={b.title} />}
    </li>
  )
}

export function CollabRow({ c, me, brief = false, current = false }: { c: Collab, me: Profile, brief?: boolean, current?: boolean }) {
  const { profiles } = useData()
  const t = useT()
  const view = perspective(c, me.id)
  const other = profiles.find(p => p.id === view.otherId)
  return (
    <li className={`collab-row ${c.unread ? 'unread' : ''} ${current ? 'current' : ''}`}>
      <Face p={other} />
      <div>
        <Link to={`/inbox/${c.id}`} className="cover" aria-current={current ? 'page' : undefined}>
          {c.title}{c.unread && <span className="sr">, unread</span>}
        </Link>
        <p>{other?.name ?? 'A member'}{!brief && <> / {statusLine(c, view, nameOf(other), t)}</>}</p>
      </div>
      <p className="meta">{!brief && <b>{reward(c.terms)}</b>}{ago(c.updatedAt)}</p>
    </li>
  )
}
