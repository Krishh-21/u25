import { useRef, useState } from 'react'
import { Link, useViewTransitionState } from 'react-router-dom'
import { AnimatePresence, useReducedMotion } from 'motion/react'
import * as m from 'motion/react-m'
import { Shuffle } from 'lucide-react'
import { modes } from '../../../shared/contracts.ts'
import type { Mode, Profile, Terms } from '../../../shared/contracts.ts'
import { Crate } from '../components/crate.tsx'
import { DealSheet } from '../components/terms.tsx'
import { useTitle } from '../components/layout.tsx'
import { BriefRow, Pic } from '../components/people.tsx'
import { TurnButton, TurnLine, useTurns } from '../components/turns.tsx'
import { Choice } from '../components/ui.tsx'
import { filterProfiles, isOpen } from '../lib/discover.ts'
import { indiaToday, modeNames, place } from '../lib/format.ts'
import { duration, easing } from '../lib/motion.ts'
import { useData } from '../lib/store.tsx'

const portrait = (p: Profile, side: 'left' | 'right', still: boolean) => ({
  initial: still ? { opacity: 0 } : { clipPath: side === 'left' ? 'inset(0 100% 0 0)' : 'inset(0 0 0 100%)' },
  animate: still ? { opacity: 1 } : { clipPath: 'inset(0 0% 0 0%)' },
  exit: { opacity: 0.99 },
  transition: { duration: still ? duration.fast : duration.slow, ease: easing.smooth },
  key: p.id,
})

function StageHalf({ p, side }: { p: Profile, side: 'left' | 'right' }) {
  const still = !!useReducedMotion()
  const to = `/p/${p.handle}`
  const moving = useViewTransitionState(to)
  const { key, ...motionProps } = portrait(p, side, still)
  return (
    <div className={`half ${side}`}>
      <div className="half-pic" style={moving ? { viewTransitionName: 'portrait' } : undefined}>
        <AnimatePresence initial={false}>
          <m.div key={key} {...motionProps}>
            <Link to={to} viewTransition aria-label={`${p.name}, open portfolio`} tabIndex={-1}>
              <Pic src={p.avatar} alt="" seed={p.name} eager />
            </Link>
          </m.div>
        </AnimatePresence>
      </div>
      <p className="half-name"><Link to={to} viewTransition>{p.name}</Link></p>
      <p className="half-craft">{[p.categories[0], place(p)].filter(Boolean).join(', ')}</p>
    </div>
  )
}

function Hero({ people }: { people: Profile[] }) {
  const { me } = useData()
  const [turn, setTurn] = useState(0)
  const n = people.length
  const left = people[(turn * 2) % n]
  const right = people[(turn * 2 + 1) % n]
  return (
    <section className="hero">
      <h1>Find your <em>feat.</em></h1>
      <div className="hero-side">
        <p>Show your work, find creators and brands, and agree on a fee, perks or a shared project.</p>
        <div className="row">
          <Link to="/creators" className="btn accent">Browse creators</Link>
          <Link to={me ? '/workspace' : '/join'} className="btn line">{me ? 'Your workspace' : 'Join Featfolk'}</Link>
        </div>
      </div>
      {n < 2 && (
        <div className="stage unnamed" aria-hidden>
          <div className="half-pic"><img src="/media/skate.webp" alt="" /></div>
          <div className="half-pic"><img src="/media/gig.webp" alt="" /></div>
          <span className="sticker"><span>feat.</span></span>
        </div>
      )}
      {n >= 2 && (
        <section className="stage" aria-label="Featured pair" aria-live="polite">
          <StageHalf p={left} side="left" />
          <StageHalf p={right} side="right" />
          {n > 2 && (
            <button type="button" className="sticker" onClick={() => setTurn(t => t + 1)} aria-label="feat. Show another pair">
              <span aria-hidden>feat.</span><Shuffle aria-hidden />
            </button>
          )}
        </section>
      )}
    </section>
  )
}

function Lineup({ people }: { people: Profile[] }) {
  const [shown, setShown] = useState((people[2] ?? people[0]).id)
  const active = people.find(p => p.id === shown) ?? people[0]
  return (
    <section className="lineup" aria-labelledby="lineup-title">
      <h2 id="lineup-title">On the lineup</h2>
      <ul>
        {people.map(p => (
          <li key={p.id} className={p.id === active.id ? 'on' : undefined}>
            <Link to={`/p/${p.handle}`} onPointerEnter={() => setShown(p.id)} onFocus={() => setShown(p.id)}>
              <Pic src={p.avatar} alt="" seed={p.name} />
              <span>{p.name}</span>
              <small>{p.categories[0]}</small>
            </Link>
          </li>
        ))}
      </ul>
      <figure aria-hidden>
        <Pic key={active.id} src={active.avatar} alt="" seed={active.name} />
        <figcaption>{active.headline}</figcaption>
      </figure>
      <Link to="/creators" className="more">See every creator</Link>
    </section>
  )
}

const example = (due: string): Record<Mode, Terms> => {
  const base: Terms = {
    mode: 'paid', currency: 'INR', fee: 8000, perk: '', payment: 'Within 7 days of approval', work: 'One 30 second film of the new menu',
    rights: 'Café’s own Instagram for 30 days', credit: 'Film by Mira', due, revisions: 1, posting: false,
  }
  const none = { fee: 0, payment: '' }
  return {
    paid: base,
    perks: { ...base, ...none, mode: 'perks', perk: 'Dinner for four, any weeknight', work: 'Five photos of the terrace' },
    mixed: { ...base, mode: 'mixed', perk: 'Tasting for two', posting: true },
    unpaid: { ...base, ...none, mode: 'unpaid', work: 'Mira films, Kai dances. Both get the raw footage', rights: 'Both portfolios, no ads', credit: 'Both names, on every post' },
    gift: { ...base, ...none, mode: 'gift', perk: 'Tasting for two', work: '', rights: '', credit: '', revisions: 0 },
  }
}

function Exchange() {
  const [mode, setMode] = useState<Mode>('mixed')
  const box = useRef<HTMLDivElement>(null)
  const turns = useTurns(box)
  const due = indiaToday(Date.now() + 21 * 86_400_000)
  const terms = example(due)
  const next = () => {
    setMode(modes[(modes.indexOf(mode) + 1) % modes.length])
    turns.setPicked(false)
  }
  return (
    <section className="exchange" aria-labelledby="exchange-title">
      <div className="exchange-pick">
        <h2 id="exchange-title">Money, a meal or a favour. Write it down.</h2>
        <div {...turns.keys}>
          <Choice
            legend="Show an example offer" hideLegend look="type" value={mode} onChange={m => { setMode(m); turns.setPicked(true) }}
            options={modes.map(m => ({ value: m, label: modeNames[m] }))}
          />
        </div>
        {turns.moves && (
          <div className="exchange-turn">
            <TurnButton turns={turns} of="switching examples" />
            <TurnLine turns={turns} id={mode} onTurn={next} />
          </div>
        )}
      </div>
      <div className="exchange-sheet" ref={box}>
        <p className="credit">Mira <i>feat.</i> {mode === 'unpaid' ? 'Kai' : 'a café'}</p>
        {/* All five share one space, so the page below never moves when they change. */}
        <div className="sheets" onPointerEnter={e => { if (e.pointerType === 'mouse') turns.setPointed(true) }} onPointerLeave={() => turns.setPointed(false)}>
          {modes.map(m => (
            <div key={m} className={m === mode ? 'on' : undefined} style={{ visibility: m === mode ? undefined : 'hidden' }}>
              <DealSheet terms={terms[m]} maker="Mira" payer={m === 'unpaid' ? 'Kai' : 'The café'} label="Example offer" />
            </div>
          ))}
        </div>
        <p className="example-note">A made-up example. <Link to="/how-it-works">How offers work</Link></p>
      </div>
    </section>
  )
}

export function Landing() {
  useTitle('')
  const { profiles, briefs, me, blocked } = useData()
  const creators = filterProfiles(profiles, 'creator', new URLSearchParams(), blocked)
  const faces = creators.filter(p => p.avatar)
  const open = briefs.filter(b => isOpen(b) && !blocked.includes(b.ownerId)).slice(0, 4)
  return (
    <div className="landing">
      <Hero people={faces} />
      {creators.length > 2 && <Lineup people={creators.slice(0, 10)} />}
      <Crate people={creators} />
      {open.length > 0 && (
        <section className="calls" aria-labelledby="calls-title">
          <h2 id="calls-title">Briefs open now</h2>
          <ul>{open.map(b => <BriefRow key={b.id} b={b} level={3} />)}</ul>
          <Link to="/briefs" className="more">See all briefs</Link>
        </section>
      )}
      <Exchange />
      {!me && (
        <section className="doors-strip" aria-label="Join Featfolk">
          <Link to="/creator/signup" className="door creator"><img src="/media/kai.webp" alt="" loading="lazy" /><span>I make things</span><small>Join as a creator</small></Link>
          <Link to="/brand/signup" className="door brand"><img src="/media/tote.webp" alt="" loading="lazy" /><span>I need things made</span><small>Join as a brand</small></Link>
        </section>
      )}
    </div>
  )
}
