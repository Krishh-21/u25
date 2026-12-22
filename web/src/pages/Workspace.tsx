import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Page } from '../components/layout.tsx'
import { BriefRow, CollabRow, Face, nameOf } from '../components/people.tsx'
import { PlatformIcon } from '../components/social.tsx'
import { FirstSteps, firstSteps } from '../components/start.tsx'
import { filterBriefs, profileProblems } from '../lib/discover.ts'
import { perspective } from '../lib/collab.ts'
import type { Bucket } from '../lib/collab.ts'
import { first, money, place } from '../lib/format.ts'
import { canConnect, offers, providers } from '../lib/social.ts'
import { useData, useMe } from '../lib/store.tsx'

function Block({ title, more, children }: { title: string, more?: [to: string, text: string], children: ReactNode }) {
  return (
    <section className="block" aria-label={title}>
      <div className="block-head"><h2>{title}</h2>{more && <Link to={more[0]}>{more[1]}</Link>}</div>
      {children}
    </section>
  )
}

export default function Workspace() {
  const me = useMe()
  const { collabs, briefs, profiles, saved, blocked, site, social, connections = [] } = useData()
  const brand = me.role === 'brand'
  const views = collabs.map(c => ({ c, view: perspective(c, me.id) }))
  const rows = (bucket: Bucket) => views.filter(v => v.view.bucket === bucket).map(v => <CollabRow key={v.c.id} c={v.c} me={me} />)
  const yours = rows('you')
  const going = rows('going')
  const waiting = rows('waiting')
  const owed = views.filter(v => v.c.stage === 'completed' && (v.view.owed.cash || v.view.owed.perk))
  const mine = briefs.filter(b => b.ownerId === me.id)
  const people = profiles.filter(p => saved.includes(p.id) && p.role === 'creator')
  const available = filterBriefs(briefs, new URLSearchParams(), profiles, blocked)
    .filter(b => b.ownerId !== me.id && !collabs.some(c => c.briefId === b.id))
  const fits = available.filter(b => me.categories.includes(b.category))
  const missing = profileProblems(me)
  const steps = firstSteps(me, { briefs, collabs, social, connections })

  const ownBriefs = (brand || mine.length > 0) && (
    <Block title="Your briefs" more={mine.length ? ['/briefs/yours', 'See all'] : ['/briefs/new', brand ? 'New brief' : 'New call']}>
      {mine.length
        ? <ul className="brief-list">{mine.map(b => <BriefRow key={b.id} b={b} level={3} />)}</ul>
        : <p className="note">Post what you need and let creators come to you.</p>}
    </Block>
  )
  return (
    <Page
      title="Home" heading={brand ? me.name : `Hey, ${first(me.name)}`} className="workspace"
      aside={(
        <div className="row">
          <Link to={brand ? '/briefs/new' : '/creators'} className="btn accent">{brand ? 'Post a brief' : 'Find someone'}</Link>
          <Link to={brand ? '/creators' : '/briefs/new'} className="btn line">{brand ? 'Find creators' : 'Post a call'}</Link>
        </div>
      )}
    >
      {!me.published && (
        <p className="strip">
          Your profile is private, so you can’t send offers yet.{missing.length > 0 && ` Still needed: ${missing.join(', ')}.`}{' '}
          <Link to={missing.length ? '/onboarding' : '/workspace/profile'}>Finish your profile</Link>
        </p>
      )}
      {!steps.length && !connections.length && canConnect(social) && (
        <section className="connect-invite" aria-label="Social accounts">
          <span className="connect-icons" aria-hidden>{providers.filter(p => offers(social, p)).map(p => <PlatformIcon key={p} provider={p} />)}</span>
          <p><b>Show a channel you have access to.</b> {social?.practice ? 'Try it here with a made-up account.' : 'It’s optional, and private until you say otherwise.'}</p>
          <Link to="/connect" className="btn line">Connect an account</Link>
        </section>
      )}
      <div className="workspace-grid">
        <div>
          {steps.length > 0
            ? <FirstSteps steps={steps} />
            : <Block title="Your move">{yours.length ? <ul>{yours}</ul> : <p className="note">Nothing is waiting on you.</p>}</Block>}
          {going.length > 0 && <Block title="In progress" more={['/bookings', 'Bookings']}><ul>{going}</ul></Block>}
          {waiting.length > 0 && <Block title="Waiting on them"><ul>{waiting}</ul></Block>}
          {brand && ownBriefs}
          {!brand && available.length > 0 && (
            <Block title={fits.length ? 'Briefs in your craft' : 'Open briefs'} more={['/briefs', 'See all']}>
              <ul className="brief-list">{(fits.length ? fits : available).slice(0, 4).map(b => <BriefRow key={b.id} b={b} level={3} />)}</ul>
            </Block>
          )}
          {!brand && ownBriefs}
        </div>
        <aside>
          {owed.length > 0 && (
            <Block title="Not confirmed yet" more={['/wallet', 'Wallet']}>
              <ul className="owed">
                {owed.map(({ c, view }) => {
                  const other = nameOf(profiles.find(p => p.id === view.otherId))
                  return (
                    <li key={c.id}>
                      <strong>{view.owed.cash ? money(c.terms.fee, c.terms.currency) : 'The perk'}</strong>
                      <p>{view.isMaker ? `from ${other}` : `to ${other}, who hasn’t confirmed it`}, for <Link to={`/inbox/${c.id}`}>{c.title}</Link></p>
                    </li>
                  )
                })}
              </ul>
              <p className="hint">{site ? 'Featfolk doesn’t hold or guarantee payments. This is only a record.' : 'Payments happen outside Featfolk. This is only a record.'}</p>
            </Block>
          )}
          <Block title="Shortlist" more={['/saved', 'All saved']}>
            {people.length
              ? (
                <ul className="mini-people">
                  {people.slice(0, 6).map(p => (
                    <li key={p.id}>
                      <Face p={p} />
                      <Link to={`/p/${p.handle}`} className="cover">{p.name}</Link>
                      <small>{[p.categories[0], place(p)].filter(Boolean).join(', ')}</small>
                    </li>
                  ))}
                </ul>
              )
              : <p className="note">Bookmark creators as you browse and they’ll collect here.</p>}
          </Block>
          {connections.length > 0 && (
            <Block title="Social accounts" more={['/connect', 'Manage']}>
              <ul className="connect-mini">
                {connections.map(c => (
                  <li key={c.id}><PlatformIcon provider={c.provider} /><span><b>{c.label}</b><small>{c.practice && 'Practice. '}{c.visible ? 'On your profile' : 'Only you can see it'}</small></span></li>
                ))}
              </ul>
            </Block>
          )}
          <Block title="Your profile" more={[`/p/${me.handle}`, 'View']}>
            <p>
              {!me.published ? 'Private draft.' : me.available ? 'Listed, and taking requests.' : 'Listed, with requests paused.'}{' '}
              <Link to="/workspace/profile">Edit profile</Link>
            </p>
          </Block>
        </aside>
      </div>
    </Page>
  )
}
