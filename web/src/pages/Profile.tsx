import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ArrowUpRight, Link2, Star } from 'lucide-react'
import type { Profile, Work } from '../../../shared/contracts.ts'
import { api } from '../../../shared/api.ts'
import { useTitle } from '../components/layout.tsx'
import { BriefRow, nameOf, Pic, SaveButton } from '../components/people.tsx'
import { Safety } from '../components/Safety.tsx'
import { Signals } from '../components/signals.tsx'
import { SocialBadges } from '../components/social.tsx'
import { CheckedBadge } from '../components/trust.tsx'
import { Dialog, Empty } from '../components/ui.tsx'
import { isOpen } from '../lib/discover.ts'
import { count, day, host, modeNames, money, place, safeUrl, withNext } from '../lib/format.ts'
import { useData, useStore } from '../lib/store.tsx'

export function CopyLink({ path, label = 'Copy link' }: { path: string, label?: string }) {
  const { say } = useStore()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + path)
      say('Link copied')
    } catch {
      say('Copying is blocked in this browser. Copy the address bar instead.', true)
    }
  }
  return <button type="button" className="icon-btn" aria-label={label} title={label} onClick={copy}><Link2 aria-hidden /></button>
}

export function Stars({ n }: { n: number }) {
  return (
    <span className="stars" role="img" aria-label={`${n} out of 5`}>
      {[1, 2, 3, 4, 5].map(i => <Star key={i} aria-hidden fill={i <= n ? 'currentColor' : 'none'} />)}
    </span>
  )
}

function Viewer({ p, n }: { p: Profile, n: number }) {
  const { me } = useData()
  const navigate = useNavigate()
  const base = `/p/${p.handle}`
  const work: Work | undefined = p.portfolio[n - 1]
  const last = p.portfolio.length
  if (!work) return null
  const go = (to: number) => { if (to >= 1 && to <= last) navigate(`${base}/work/${to}`, { replace: true, preventScrollReset: true }) }
  const url = safeUrl(work.url)
  return (
    <Dialog
      title={work.title} className="viewer" onClose={() => navigate(base, { preventScrollReset: true })}
      onKeyDown={key => { if (key === 'ArrowRight') go(n + 1); else if (key === 'ArrowLeft') go(n - 1) }}
    >
      <div className="viewer-pic" key={n}><Pic src={work.image} alt={work.title} seed={work.title} eager size="full" /></div>
      <div className="viewer-text">
        <p>{work.role ? `${work.role} by ${p.name}` : `By ${p.name}`}</p>
        {me?.id !== p.id && <Approach p={p} />}
        {url && <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="btn line">See it on {host(url)} <ArrowUpRight aria-hidden /></a>}
        <div className="viewer-nav">
          {n > 1 && <Link replace preventScrollReset to={`${base}/work/${n - 1}`} className="icon-btn" aria-label="Previous piece"><ArrowLeft aria-hidden /></Link>}
          <span>{n} of {last}</span>
          {n < last && <Link replace preventScrollReset to={`${base}/work/${n + 1}`} className="icon-btn" aria-label="Next piece"><ArrowRight aria-hidden /></Link>}
          <CopyLink path={`${base}/work/${n}`} label="Copy link to this piece" />
        </div>
      </div>
    </Dialog>
  )
}

function Approach({ p }: { p: Profile }) {
  const { me, blocked } = useData()
  const { act } = useStore()
  const name = nameOf(p)
  if (blocked.includes(p.id)) {
    return (
      <p className="note">
        You blocked {p.name}. <button type="button" className="link" onClick={() => act(() => api.block(p.id, false), 'Unblocked')}>Unblock</button>
      </p>
    )
  }
  if (me?.role === 'brand' && p.role === 'brand') return <p className="note">Brands can only make offers to creators.</p>
  if (!p.available) return <p className="note">{name} isn’t taking direct requests right now.{p.role === 'brand' && ' You can still apply to their open briefs.'}</p>
  const to = `/propose/${p.handle}`
  return (
    <Link to={me ? to : withNext('/join', to)} className="btn accent big">
      {me?.role === 'brand' ? `Make ${name} an offer` : `Pitch ${name}`}
    </Link>
  )
}

export function ProfilePage() {
  const { handle, n } = useParams()
  const { profiles, me, briefs, reviews } = useData()
  const p = profiles.find(x => x.handle === handle)
  const mine = !!p && p.id === me?.id
  const visible = p && (p.published || mine) ? p : undefined
  useTitle(visible?.name ?? 'Profile not found')
  if (!visible) {
    return (
      <Empty level={1} title="This profile is private or no longer here">
        <p>There are plenty of other people to meet.</p>
        <Link to="/creators" className="btn solid">Browse creators</Link>
      </Empty>
    )
  }
  const own = briefs.filter(b => b.ownerId === visible.id && isOpen(b))
  const feedback = reviews.filter(r => r.profileId === visible.id)
  const links = visible.links.map(safeUrl).filter(u => u !== undefined)
  const facts: [string, string][] = [
    ['Makes', visible.formats.join(', ')],
    ['Open to', visible.accepts.map(m => modeNames[m]).join(', ')],
  ]
  // What people check before they ask, so it sits by the name.
  const quick: [string, string][] = [
    ['Starts at', visible.startingFee > 0 ? money(visible.startingFee, visible.currency) : ''],
    ['Speaks', visible.languages.join(', ')],
    ['Finished here', visible.completed ? count(visible.completed, 'project') : ''],
  ]
  const work = visible.portfolio.length > 0 && (
    <section className="work" aria-label="Work">
      <ul className={`gallery n${Math.min(visible.portfolio.length, 6)}`}>
        {visible.portfolio.map((w, i) => (
          <li key={i} className={w.image ? undefined : 'text-only'}>
            <Link to={`/p/${visible.handle}/work/${i + 1}`} preventScrollReset>
              {w.image ? <Pic src={w.image} alt="" seed={w.title} /> : null}
              <span><b>{w.title}</b>{w.role && <small>{w.role}</small>}{!w.image && safeUrl(w.url) && <small>{host(w.url)}</small>}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
  const calls = own.length > 0 && (
    <section className="calls inset" aria-labelledby="own-briefs">
      <h2 id="own-briefs">Open briefs</h2>
      <ul>{own.map(b => <BriefRow key={b.id} b={b} level={3} />)}</ul>
    </section>
  )
  return (
    <article className={`profile ${visible.role}`}>
      {mine && !visible.published && <p className="strip">Only you can see this until you publish. <Link to="/workspace/profile">Edit profile</Link></p>}
      <header>
        <div className="profile-pic" style={{ viewTransitionName: n ? undefined : 'portrait' }}><Pic src={visible.avatar} alt={`${visible.name}`} seed={visible.name} eager /></div>
        <div className="profile-id">
          <h1>{visible.name}</h1>
          <p className="lede">{visible.headline}</p>
          <dl className="quick">
            {quick.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
            {feedback.length > 0 && <div><dt>Reviews</dt><dd><a href="#reviews-title">{feedback.length}<span className="sr">, read them</span></a></dd></div>}
          </dl>
          {visible.checked && <CheckedBadge />}
          <Signals p={visible} />
          <SocialBadges key={visible.id} badges={visible.socials} />
          <p className="meta">{[visible.categories.join(', '), place(visible), visible.country].filter(Boolean).join(' / ')}</p>
          <div className="row">
            {mine ? <Link to="/workspace/profile" className="btn solid big">Edit profile</Link> : <Approach p={visible} />}
            <SaveButton id={visible.id} name={visible.name} />
            <CopyLink path={`/p/${visible.handle}`} />
            {me && !mine && <Safety p={visible} />}
          </div>
          {visible.demo && <p className="fine">Fictional sample profile</p>}
        </div>
      </header>
      {visible.role === 'brand' ? <>{calls}{work}</> : work}
      <section className="about" aria-label="About">
        {visible.bio && <p className="bio">{visible.bio}</p>}
        <dl>
          {facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          {links.length > 0 && (
            <div>
              <dt>Elsewhere</dt>
              <dd>{links.map(url => <a key={url} href={url} target="_blank" rel="noopener noreferrer nofollow">{host(url)} <ArrowUpRight aria-hidden /></a>)}</dd>
            </div>
          )}
        </dl>
      </section>
      {visible.role === 'creator' && calls}
      {feedback.length > 0 && (
        <section className="reviews" aria-labelledby="reviews-title">
          <h2 id="reviews-title">After working together</h2>
          <ul>
            {feedback.map(r => {
              const author = profiles.find(x => x.id === r.authorId)
              return (
                <li key={r.id}>
                  <Stars n={r.stars} />
                  <blockquote>{r.text}</blockquote>
                  <p>{author?.published ? <Link to={`/p/${author.handle}`}>{author.name}</Link> : author?.name ?? 'A past collaborator'}, {day(r.at)}</p>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {n && <Viewer p={visible} n={Number(n)} />}
    </article>
  )
}

