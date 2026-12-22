import { Link } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import type { Profile, Snapshot } from '../../../shared/contracts.ts'
import { canConnect } from '../lib/social.ts'

type Step = { text: string, why: string, to: string, done: boolean }

/** The first things worth doing, until the first project starts. Nothing here is required. */
export function firstSteps(me: Profile, { briefs, collabs, social, connections = [] }: Pick<Snapshot, 'briefs' | 'collabs' | 'social' | 'connections'>): Step[] {
  if (!me.published || collabs.length) return []
  const brand = me.role === 'brand'
  const show: Step = brand
    ? { text: 'Post your first brief', why: 'Creators apply, and you choose.', to: '/briefs/new', done: briefs.some(b => b.ownerId === me.id) }
    : { text: 'Add a piece of work', why: 'It’s the first thing people look at.', to: '/workspace/profile', done: me.portfolio.length > 0 }
  const link: Step = {
    text: 'Connect a channel', why: social?.practice ? 'Try it here with a made-up account.' : 'Optional, and private until you say otherwise.',
    to: '/connect', done: connections.length > 0,
  }
  return [
    { text: brand ? 'Add your logo or a photo' : 'Add a photo of you', why: 'A profile with a face is easier to trust.', to: '/workspace/profile', done: !!me.avatar },
    show,
    ...(connections.length || canConnect(social) ? [link] : []),
    brand
      ? { text: 'Ask a creator', why: 'Send an offer to someone whose work you like.', to: '/creators', done: false }
      : { text: 'Apply to a casting call', why: 'See who’s looking right now.', to: '/briefs', done: false },
  ]
}

export function FirstSteps({ steps }: { steps: Step[] }) {
  const done = steps.filter(s => s.done).length
  return (
    <section className="block first-steps" aria-labelledby="first-steps">
      <div className="block-head"><h2 id="first-steps">Get going</h2><p className="meta">{done} of {steps.length} done</p></div>
      <ol>
        {steps.map(s => (
          <li key={s.text} className={s.done ? 'done' : undefined}>
            <span className="step-mark" aria-hidden>{s.done && <Check />}</span>
            {s.done
              ? <p><b>{s.text}</b><span className="sr">, done</span></p>
              : <p><Link to={s.to} className="cover"><b>{s.text}</b></Link><small>{s.why}</small></p>}
            {!s.done && <ArrowRight aria-hidden />}
          </li>
        ))}
      </ol>
    </section>
  )
}
