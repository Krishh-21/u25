import { useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import * as m from 'motion/react-m'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import type { Profile } from '../../../shared/contracts.ts'
import { first, place } from '../lib/format.ts'
import { easing } from '../lib/motion.ts'
import { Pic } from './people.tsx'
import { TurnButton, TurnLine, usePointing, useTurns } from './turns.tsx'

const room = 8
const wrap = (i: number, n: number) => ((i % n) + n) % n

/** A different craft behind each tab first, then whatever else fits. */
function recordsOf(people: Profile[]) {
  const images = new Set<string>()
  const crafts = new Set<string>()
  const all = people
    .flatMap(p => p.portfolio.map((w, i) => ({ p, w, i, craft: p.categories[0] ?? 'More work' })))
    // Everyone's first piece before anyone's second.
    .sort((a, b) => a.i - b.i)
    .filter(({ w }) => w.image && !images.has(w.image) && images.add(w.image))
  const leads = all.filter(r => !crafts.has(r.craft) && crafts.add(r.craft))
  return [...leads, ...all.filter(r => !leads.includes(r))].slice(0, room)
}

// Records further back stand higher and look smaller. Heights are in parts of the record itself.
const lift = (depth: number) => `${(-124 * (1 - 0.9 ** depth)).toFixed(2)}%`
const size = (depth: number) => 1 - 0.026 * depth

/** Steps are positive when records in front flip over, and negative when they come back. */
function move(depth: number, was: number, steps: number, n: number) {
  // --d is how far back a record stands: what covers it, and how much shade it gets. Motion never animates zIndex itself.
  const rest = { y: lift(depth), scale: size(depth), rotateX: 0, opacity: 1, '--d': depth }
  const flips = steps > 0 ? was < steps : depth < -steps
  if (!flips) return { animate: rest, transition: { duration: 0.46, delay: steps > 0 ? 0.14 : 0, ease: easing.sharp } }
  // Leaning forward until it is out of sight in front, then in behind the others. Coming back is the same in reverse.
  const over = { y: '3%', scale: 0.95, rotateX: -76, opacity: 1, '--d': (steps > 0 ? was : depth) - room }
  const behind = { y: lift(n), scale: size(n), rotateX: 0, opacity: 0, '--d': n }
  const [a, b] = steps > 0 ? [over, behind] : [behind, over]
  const path = <K extends keyof typeof rest>(k: K) => [null, a[k], b[k], rest[k]]
  const turned = steps > 0 ? 0.6 : 0.3
  // One easing per step: a single one is spread over the whole fade, but over each step of the movement.
  return {
    animate: { y: path('y'), scale: path('scale'), rotateX: path('rotateX'), opacity: path('opacity'), '--d': path('--d') },
    transition: { duration: 0.68, delay: (steps > 0 ? was : -steps - 1 - depth) * 0.09, times: [0, turned, turned + 0.01, 1], ease: [easing.sharp, 'linear' as const, easing.sharp] },
  }
}

export function Crate({ people }: { people: Profile[] }) {
  const records = recordsOf(people)
  const n = records.length
  const [turn, setTurn] = useState({ front: 0, from: 0, steps: 0 })
  const [said, setSaid] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const turns = useTurns(box)
  const pointing = usePointing(turns)
  if (n < 3) return null
  const front = wrap(turn.front, n)
  const now = records[front]
  const pathOf = (r: typeof now) => `/p/${r.p.handle}/work/${r.i + 1}`
  const go = (to: number, picked = true) => {
    const next = wrap(to, n)
    const ahead = wrap(next - front, n)
    if (ahead) setTurn({ front: next, from: front, steps: ahead > n / 2 ? ahead - n : ahead })
    turns.setPicked(picked)
    return next
  }
  // The arrows keep the focus, so they say what came up. A tab says it by itself.
  const step = (by: number) => {
    const { w, p } = records[go(front + by)]
    setSaid(`${w.title} by ${p.name}`)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowRight: front + 1, ArrowLeft: front - 1, Home: 0, End: n - 1 }[e.key]
    if (to === undefined) return
    e.preventDefault()
    e.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[go(to)].focus({ preventScroll: true })
  }
  return (
    <section className="crate" aria-labelledby="crate-title">
      <div className="crate-in">
        <h2 id="crate-title">Dig through the crate</h2>
        <div className="crate-box" ref={box} role="tablist" aria-label="Recent work by craft" onKeyDown={onKeyDown} {...pointing} {...turns.keys}>
          <span className="crate-walls" aria-hidden />
          {records.map((r, i) => {
            const depth = wrap(i - front, n)
            const { animate, transition } = move(depth, wrap(i - turn.from, n), turns.moves ? turn.steps : 0, n)
            return (
              <m.div
                key={r.p.id + r.i} className={`slot ${depth ? '' : 'on'}`} style={{ '--x': i % 3 } as CSSProperties}
                initial={false} animate={animate} transition={turns.moves ? transition : { duration: 0 }}
              >
                <button type="button" role="tab" id={`record-${i}`} aria-selected={!depth} aria-controls="record" tabIndex={depth ? -1 : 0} onClick={() => go(i)}>
                  <span>{r.craft}</span><span className="sr">: {r.w.title} by {r.p.name}</span>
                </button>
                <Link
                  to={pathOf(r)} className="sleeve" tabIndex={-1} aria-hidden draggable={false}
                  onClick={e => { if (depth) { e.preventDefault(); go(i) } }}
                >
                  <Pic src={r.w.image} alt="" seed={r.w.title} size="small" />
                  <span className="hype" style={{ '--n': first(r.p.name).length } as CSSProperties}><i>feat.</i>{first(r.p.name)}</span>
                </Link>
              </m.div>
            )
          })}
          <span className="crate-lip" aria-hidden>
            <TurnLine turns={turns} id={now.p.id + now.i} onTurn={() => go(front + 1, false)} />
            <b><i>feat.</i>folk</b><small>{n} pieces</small>
          </span>
        </div>
        <div className="crate-now" {...pointing} {...turns.keys}>
          {/* Every title keeps its place, so the page below never moves when they change. */}
          <div className="crate-names" role="tabpanel" id="record" aria-labelledby={`record-${front}`}>
            {records.map((r, i) => (
              <div key={r.p.id + r.i} className={i === front ? 'on' : undefined} style={{ visibility: i === front ? undefined : 'hidden' }}>
                <h3>{r.w.title}</h3>
                <p>{r.p.name}</p>
                <p className="meta">{[r.w.role, place(r.p)].filter(Boolean).join(', ')}</p>
              </div>
            ))}
          </div>
          <div className="row">
            <Link to={pathOf(now)} className="btn accent">See the work<span className="sr">: {now.w.title}</span></Link>
            <button type="button" className="icon-btn" aria-label="Previous record" onClick={() => step(-1)}><ArrowLeft aria-hidden /></button>
            <button type="button" className="icon-btn" aria-label="Next record" onClick={() => step(1)}><ArrowRight aria-hidden /></button>
            <TurnButton turns={turns} of="flipping records" />
          </div>
          <p className="sr" aria-live="polite">{said}</p>
        </div>
      </div>
    </section>
  )
}
