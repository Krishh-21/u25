import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import { Applicants, Fits } from '../components/applicants.tsx'
import type { Brief } from '../../../shared/contracts.ts'
import { useTitle } from '../components/layout.tsx'
import { Pic, SaveButton } from '../components/people.tsx'
import { DealSheet, Disclosure } from '../components/terms.tsx'
import { Button, Dialog, Empty } from '../components/ui.tsx'
import { day, indiaToday, reward, withNext } from '../lib/format.ts'
import { useData, useStore } from '../lib/store.tsx'
import { CopyLink } from './Profile.tsx'

export function BriefMissing() {
  return (
    <Empty level={1} title="We can’t find that brief">
      <p>It may have been removed. Other people are looking too.</p>
      <Link to="/briefs" className="btn solid">See open briefs</Link>
    </Empty>
  )
}

function Decide({ b }: { b: Brief }) {
  const { me, collabs } = useData()
  const { act } = useStore()
  const [asking, setAsking] = useState(false)
  if (b.ownerId === me?.id) {
    if (!b.open) return <p className="note">Applications are closed</p>
    return (
      <>
        <Button look="line" onClick={() => setAsking(true)}>Close applications</Button>
        {asking && (
          <Dialog title="Close this brief?" onClose={() => setAsking(false)}>
            <p>No one new can apply, and you can’t reopen it. Applications you already have stay open for a decision.</p>
            <div className="row">
              <Button onClick={async () => { if (await act(() => api.close(b.id), 'Closed to new applicants')) setAsking(false) }}>Yes, close</Button>
              <Button look="line" onClick={() => setAsking(false)}>Keep it open</Button>
            </div>
          </Dialog>
        )}
      </>
    )
  }
  const applied = collabs.find(c => c.briefId === b.id && c.makerId === me?.id)
  if (applied) return <Link to={`/inbox/${applied.id}`} className="btn solid big">View your application</Link>
  if (!b.open || b.deadline < indiaToday()) return <p className="note">Applications are closed</p>
  if (me?.role === 'brand') return <p className="note">Only creators can apply to briefs.</p>
  const to = `/briefs/${b.id}/apply`
  return <Link to={me ? to : withNext('/creator/signup', to)} className="btn accent big">Apply</Link>
}

export function BriefPage() {
  const { id } = useParams()
  const { briefs, profiles, me } = useData()
  const b = briefs.find(x => x.id === id)
  useTitle(b?.title ?? 'Brief not found')
  if (!b) return <BriefMissing />
  const owner = profiles.find(p => p.id === b.ownerId)
  const mine = b.ownerId === me?.id
  const commercial = b.terms.mode !== 'unpaid' && (b.terms.posting || b.terms.mode === 'gift')
  return (
    <article className="brief-page">
      <header>
        <div>
          <h1>{b.title}</h1>
          <p className="lede">
            {owner ? <Link to={`/p/${owner.handle}`}>{owner.name}</Link> : 'A member'}
            {' '}is looking for {/^[aeiou]/i.test(b.category) ? 'an' : 'a'} {b.category.toLowerCase()} creator
          </p>
        </div>
        <Pic src={b.image} alt="" seed={b.title} eager />
      </header>
      <div className="split">
        <div className="brief-body">
          <p className="bio">{b.description}</p>
          <dl className="facts">
            <div><dt>Offer</dt><dd>{reward(b.terms)}</dd></div>
            <div><dt>Where</dt><dd>{[b.location, b.remote && 'Remote'].filter(Boolean).join(' / ')}</dd></div>
            {b.languages.length > 0 && <div><dt>Languages</dt><dd>{b.languages.join(', ')}</dd></div>}
            <div><dt>Apply by</dt><dd>{day(b.deadline)}</dd></div>
          </dl>
          {mine && <section aria-labelledby="applicants-title"><h2 id="applicants-title">Applicants</h2><Applicants b={b} /></section>}
          {mine && b.open && <Fits b={b} />}
        </div>
        <aside>
          <DealSheet terms={b.terms} maker="The creator" payer={owner?.name ?? 'The owner'} label="Offered terms" />
          {commercial && <Disclosure />}
          {owner?.demo && <p className="fine">Fictional sample brief</p>}
          <div className={mine || me?.role === 'brand' ? 'row' : 'row act'}>
            <Decide b={b} />
            {!mine && <SaveButton id={b.id} name={b.title} />}
            <CopyLink path={`/briefs/${b.id}`} />
          </div>
        </aside>
      </div>
    </article>
  )
}
