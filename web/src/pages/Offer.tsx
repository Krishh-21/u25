import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import { modes } from '../../../shared/contracts.ts'
import type { Brief, Profile, Proposal, Terms } from '../../../shared/contracts.ts'
import { Page } from '../components/layout.tsx'
import { Face, nameOf, SampleNotice } from '../components/people.tsx'
import { DealSheet, TermsForm } from '../components/terms.tsx'
import { Button, Choice, Empty, Form, Text } from '../components/ui.tsx'
import { indiaToday, withNext } from '../lib/format.ts'
import { useData, useMe, useStore } from '../lib/store.tsx'
import { blankTerms, cleanTerms, termsProblems } from '../lib/terms.ts'
import { BriefMissing } from './Brief.tsx'

export function PublishFirst({ next }: { next: string }) {
  return (
    <Empty level={1} title="Your profile comes first">
      <p>The other person will want to see who’s asking. Publish a short profile and you’ll come straight back here.</p>
      <Link to={withNext('/onboarding', next)} className="btn accent">Finish your profile</Link>
    </Empty>
  )
}

function Stop({ title, children, to, text }: { title: string, children?: ReactNode, to: string, text: string }) {
  return <Empty level={1} title={title}>{children}<Link to={to} className="btn solid">{text}</Link></Empty>
}

function useSend() {
  const { run } = useStore()
  const { collabs } = useData()
  const navigate = useNavigate()
  return async (proposal: Proposal) => {
    const known = new Set(collabs.map(c => c.id))
    const result = await run(() => api.propose(proposal), 'Sent')
    if (!result.ok) return result.message
    const created = result.data.collabs.find(c => !known.has(c.id))
    navigate(created ? `/inbox/${created.id}` : '/inbox')
    return null
  }
}

function Credit({ left, right }: { left: Profile, right: Profile }) {
  return <p className="credit"><Face p={left} /><Face p={right} /><span>{nameOf(left)} <i>feat.</i> {nameOf(right)}</span></p>
}

const need3 = (text: string) => text.trim().length < 3 ? 'Add at least 3 characters.' : undefined

export function Propose() {
  const me = useMe()
  const { profiles, blocked } = useData()
  const { handle } = useParams()
  const them = profiles.find(p => p.handle === handle)
  if (!them || !them.published) {
    return <Stop title="This profile is private or no longer here" to="/creators" text="Browse creators" />
  }
  const back = { to: `/p/${them.handle}`, text: `Back to ${nameOf(them)}` }
  if (them.id === me.id) return <Stop title="That’s you" {...back}><p>Pick someone else to work with.</p></Stop>
  if (me.role === 'brand' && them.role === 'brand') return <Stop title="Brands can only make offers to creators" {...back} />
  if (blocked.includes(them.id)) return <Stop title={`You blocked ${them.name}`} {...back}><p>Unblock them to get in touch.</p></Stop>
  if (!them.available) return <Stop title={`${nameOf(them)} isn’t taking direct requests`} {...back}><p>Save the profile and check again later.</p></Stop>
  if (!me.published) return <PublishFirst next={`/propose/${them.handle}`} />
  return <ProposeForm key={them.id} me={me} them={them} />
}

function ProposeForm({ me, them }: { me: Profile, them: Profile }) {
  const send = useSend()
  const allowed = modes.filter(m => them.accepts.includes(m))
  const peers = me.role === 'creator' && them.role === 'creator'
  const [maker, setMaker] = useState<'me' | 'them'>(me.role === 'creator' ? 'me' : 'them')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [terms, setTerms] = useState<Terms>(() => ({ ...blankTerms(me.currency), mode: allowed[0] ?? 'paid' }))
  const [tried, setTried] = useState(false)
  const theirName = nameOf(them)
  const names = maker === 'me' ? { maker: 'You', payer: theirName } : { maker: theirName, payer: 'You' }
  const problems = termsProblems(terms)
  const submit = () => {
    setTried(true)
    if (need3(title) || need3(message) || Object.keys(problems).length) return false as const
    return send({
      recipientId: them.id, makerId: maker === 'me' ? me.id : them.id, title: title.trim(), message: message.trim(), terms: cleanTerms(terms),
    })
  }
  return (
    <Page title={me.role === 'brand' ? `Make ${theirName} an offer` : `Pitch ${theirName}`} className="offer">
      <div className="split">
        <Form onSubmit={submit}>
          {busy => (
            <>
              <Text label="Title" value={title} max={100} error={tried ? need3(title) : undefined} onChange={setTitle} placeholder="Give the idea a name" />
              <Text label="Message" rows={5} value={message} max={1500} error={tried ? need3(message) : undefined} onChange={setMessage} hint={`Say why ${theirName}, and what you have in mind.`} />
              {peers && (
                <Choice
                  legend="Who makes the work?" value={maker} onChange={setMaker}
                  options={[
                    { value: 'me', label: 'I make it', note: `${theirName} pays or provides the perks, if there are any` },
                    { value: 'them', label: `${theirName} makes it`, note: 'You pay or provide the perks, if there are any' },
                  ]}
                />
              )}
              <TermsForm value={terms} onChange={setTerms} problems={tried ? problems : {}} modes={allowed} {...names} />
              <SampleNotice people={[me, them]} />
              <Button type="submit" look="accent" className="big" busy={busy}>Send offer</Button>
            </>
          )}
        </Form>
        <aside className="offer-preview">
          <Credit left={me} right={them} />
          <DealSheet terms={cleanTerms(terms)} {...names} label="Your offer so far" />
          <p className="fine">{theirName} can accept, decline or counter. Nothing is agreed until then.</p>
        </aside>
      </div>
    </Page>
  )
}

export function Apply() {
  const me = useMe()
  const { id } = useParams()
  const { briefs, collabs, profiles } = useData()
  const b = briefs.find(x => x.id === id)
  if (!b) return <BriefMissing />
  const back = { to: `/briefs/${b.id}`, text: 'Back to the brief' }
  const applied = collabs.find(c => c.briefId === b.id && c.makerId === me.id)
  if (applied) return <Stop title="You’ve already applied" to={`/inbox/${applied.id}`} text="View your application" />
  if (b.ownerId === me.id) return <Stop title="This is your own brief" {...back} />
  if (me.role !== 'creator') return <Stop title="Only creators can apply to briefs" {...back} />
  if (!b.open || b.deadline < indiaToday()) return <Stop title="Applications are closed" to="/briefs" text="See open briefs" />
  if (!me.published) return <PublishFirst next={`/briefs/${b.id}/apply`} />
  return <ApplyForm me={me} b={b} owner={profiles.find(p => p.id === b.ownerId)} />
}

function ApplyForm({ me, b, owner }: { me: Profile, b: Brief, owner: Profile | undefined }) {
  const send = useSend()
  const [message, setMessage] = useState('')
  const [custom, setCustom] = useState<'as-is' | 'changed'>('as-is')
  const [terms, setTerms] = useState(b.terms)
  const [tried, setTried] = useState(false)
  const names = { maker: 'You', payer: nameOf(owner) }
  const changed = custom === 'changed'
  const problems = changed ? termsProblems(terms) : {}
  const sheet = changed ? cleanTerms(terms) : b.terms
  const submit = () => {
    setTried(true)
    if (need3(message) || Object.keys(problems).length) return false as const
    return send({ recipientId: b.ownerId, makerId: me.id, briefId: b.id, title: b.title, message: message.trim(), terms: sheet })
  }
  return (
    <Page title={`Apply to ${b.title}`} className="offer">
      <div className="split">
        <Form onSubmit={submit}>
          {busy => (
            <>
              <Text label="Your pitch" rows={6} value={message} max={1500} error={tried ? need3(message) : undefined} onChange={setMessage} hint="Your profile goes with it, so talk about this one." />
              <Choice
                legend="Terms" value={custom} onChange={setCustom}
                options={[
                  { value: 'as-is', label: 'Happy with these terms', note: 'Apply with what the brief offers' },
                  { value: 'changed', label: 'Suggest changes', note: 'Send your own version for them to consider' },
                ]}
              />
              {changed && <TermsForm value={terms} onChange={setTerms} problems={tried ? problems : {}} modes={modes} {...names} />}
              <SampleNotice people={[me, owner]} />
              <Button type="submit" look="accent" className="big" busy={busy}>Send application</Button>
            </>
          )}
        </Form>
        <aside className="offer-preview">
          {owner && <Credit left={me} right={owner} />}
          <DealSheet terms={sheet} before={changed ? b.terms : undefined} {...names} label="Terms you’re applying with" />
        </aside>
      </div>
    </Page>
  )
}
