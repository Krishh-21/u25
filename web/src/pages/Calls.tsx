import { Link } from 'react-router-dom'
import { CallTabs, Page } from '../components/layout.tsx'
import { BriefRow, CollabRow } from '../components/people.tsx'
import { Empty } from '../components/ui.tsx'
import { useData, useMe } from '../lib/store.tsx'

const post = <Link to="/briefs/new" className="btn solid">Post a call</Link>

export function YourCalls() {
  const me = useMe()
  const { briefs } = useData()
  const mine = briefs.filter(b => b.ownerId === me.id)
  const open = mine.filter(b => b.open)
  const closed = mine.filter(b => !b.open)
  return (
    <Page title="Your calls" heading="Casting calls" aside={post}>
      <CallTabs />
      {!mine.length && <Empty title="You haven’t posted a call"><p>Say what you need and what you’re offering. Creators come to you.</p></Empty>}
      {open.length > 0 && <section aria-label="Open calls"><ul className="brief-list">{open.map(b => <BriefRow key={b.id} b={b} />)}</ul></section>}
      {closed.length > 0 && <section className="calls-closed" aria-labelledby="closed-title"><h2 id="closed-title">Closed</h2><ul className="brief-list">{closed.map(b => <BriefRow key={b.id} b={b} level={3} />)}</ul></section>}
    </Page>
  )
}

export function Applied() {
  const me = useMe()
  const { collabs } = useData()
  const sent = collabs.filter(c => c.briefId && c.senderId === me.id)
  return (
    <Page title="Your applications" heading="Casting calls" aside={post}>
      <CallTabs />
      {sent.length
        ? <ul>{sent.map(c => <CollabRow key={c.id} c={c} me={me} />)}</ul>
        : <Empty title="No applications yet"><p>{me.role === 'brand' ? 'Only creators can apply to calls.' : 'Apply to a call and follow the answer here.'}</p><Link to="/briefs" className="btn solid">See open calls</Link></Empty>}
    </Page>
  )
}
