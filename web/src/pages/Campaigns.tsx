import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import { currencies } from '../../../shared/contracts.ts'
import type { Campaign, CampaignInput, Currency } from '../../../shared/contracts.ts'
import { CallTabs, Page } from '../components/layout.tsx'
import { BriefRow, CollabRow, nameOf } from '../components/people.tsx'
import { big } from '../components/results.tsx'
import { Button, Check, Dialog, differs, Empty, Form, Select, sent, Text } from '../components/ui.tsx'
import { progress } from '../lib/campaigns.ts'
import { perspective } from '../lib/collab.ts'
import { count, day, money, reward } from '../lib/format.ts'
import { useData, useMe, useStore } from '../lib/store.tsx'

function BrandsOnly() {
  return <Empty level={1} title="Campaigns are for brands"><p>Your own projects are all in Bookings.</p><Link to="/bookings" className="btn solid">Open Bookings</Link></Empty>
}

/** One form for a new campaign and for changing one, since both ask the same things. */
function CampaignForm({ from, onClose }: { from?: Campaign, onClose: (id?: string) => void }) {
  const me = useMe()
  const { briefs, collabs, campaigns = [], profiles } = useData()
  const { run } = useStore()
  const [name, setName] = useState(from?.name ?? '')
  const [budget, setBudget] = useState(from?.budget ? String(from.budget) : '')
  const [currency, setCurrency] = useState<Currency>(from?.currency ?? me.currency)
  const [briefIds, setBriefs] = useState(from?.briefIds ?? [])
  const [collabIds, setCollabs] = useState(from?.collabIds ?? [])
  const now = { name, budget, currency, briefIds, collabIds }
  const [start] = useState(now)
  const [tried, setTried] = useState(false)
  const amount = budget.trim() ? Number(budget.replace(/[,\s]/g, '')) : 0
  const errors = {
    name: name.trim().length < 2 ? 'Add a name.' : undefined,
    budget: !(amount >= 0) || amount > 99_999_999.99 || Math.round(amount * 100) / 100 !== amount ? 'Use an amount like 50,000, or leave it empty.' : undefined,
  }
  const mine = briefs.filter(b => b.ownerId === me.id)
  const paid = collabs.filter(c => c.makerId !== me.id && (!['declined', 'withdrawn'].includes(c.stage) || collabIds.includes(c.id)))
  const elsewhere = (id: string) => {
    const other = campaigns.find(x => x.id !== from?.id && (x.briefIds.includes(id) || x.collabIds.includes(id)))
    return other && `In ${other.name} now. Choosing it moves it here.`
  }
  const flip = (list: string[], id: string, on: boolean) => on ? [...list, id] : list.filter(x => x !== id)
  const submit = async () => {
    setTried(true)
    if (errors.name || errors.budget) return false as const
    const input: CampaignInput = { name: name.trim(), currency, budget: amount, briefIds, collabIds }
    const known = new Set(campaigns.map(x => x.id))
    const result = await run(() => from ? api.updateCampaign(from.id, input) : api.createCampaign(input), 'Campaign saved')
    if (!result.ok) return result.message
    onClose(result.data.campaigns?.find(x => !known.has(x.id))?.id)
    return null
  }
  return (
    <Dialog title={from ? 'Change campaign' : 'New campaign'} className="roomy" onClose={() => onClose()} unsaved={differs(now, start)}>
      <p>Only you can see your campaigns. The budget is for your planning, and nothing is charged.</p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            <Text label="Name" value={name} max={80} placeholder="Diwali launch" onChange={setName} error={tried ? errors.name : undefined} />
            <div className="pair">
              <Text label="Budget (optional)" value={budget} max={14} onChange={setBudget} error={tried ? errors.budget : undefined} />
              <Select label="Currency" value={currency} options={currencies} onChange={v => setCurrency(v as Currency)} />
            </div>
            {mine.length > 0 && (
              <fieldset className="ticks"><legend>Briefs</legend><p className="hint">Everyone who applies to a brief you tick is counted too.</p>
                {mine.map(b => <Check key={b.id} label={b.title} hint={elsewhere(b.id)} checked={briefIds.includes(b.id)} onChange={on => setBriefs(old => flip(old, b.id, on))} />)}
              </fieldset>
            )}
            {paid.length > 0 && (
              <fieldset className="ticks"><legend>Projects</legend>
                {paid.map(c => <Check key={c.id} label={`${c.title}, ${nameOf(profiles.find(p => p.id === perspective(c, me.id).otherId))}, ${reward(c.terms)}`} hint={elsewhere(c.id)} checked={collabIds.includes(c.id)} onChange={on => setCollabs(old => flip(old, c.id, on))} />)}
              </fieldset>
            )}
            <Button type="submit" busy={busy}>Save campaign</Button>
          </>
        )}
      </Form>
    </Dialog>
  )
}

function Budget({ campaign: x }: { campaign: Campaign }) {
  const { collabs } = useData()
  const { committed, left } = progress(x, collabs)
  if (!x.budget) return <p className="meta">{money(committed, x.currency)} agreed, no budget set</p>
  return (
    <div className={`budget ${left < 0 ? 'over' : ''}`}>
      <span className="bar" aria-hidden><span style={{ width: `${Math.min(100, committed / x.budget * 100)}%` }} /></span>
      <p className="meta">{money(committed, x.currency)} agreed of {money(x.budget, x.currency)}, {left < 0 ? `${money(-left, x.currency)} over` : `${money(left, x.currency)} left`}</p>
    </div>
  )
}

export function Campaigns() {
  const me = useMe()
  const { campaigns = [], collabs } = useData()
  const navigate = useNavigate()
  const [adding, setAdding] = useState(false)
  if (me.role !== 'brand') return <BrandsOnly />
  return (
    <Page title="Campaigns" heading="Casting calls" aside={<Button onClick={() => setAdding(true)}>New campaign</Button>}>
      <CallTabs />
      {campaigns.length
        ? (
          <ul className="campaigns" aria-label="Campaigns">
            {campaigns.map(x => {
              const p = progress(x, collabs)
              return (
                <li key={x.id}>
                  <h2><Link to={`/campaigns/${x.id}`} className="cover">{x.name}</Link></h2>
                  <p>{count(p.live, 'project')} agreed, {p.done} finished{p.pending > 0 && `, ${p.pending} still talking`}{p.next && `, next due ${day(p.next)}`}</p>
                  <Budget campaign={x} />
                </li>
              )
            })}
          </ul>
        )
        : <Empty title="Run several creators as one campaign"><p>Group briefs and projects under one name to see the budget, due dates and results together.</p></Empty>}
      {adding && <CampaignForm onClose={id => { setAdding(false); if (id) void navigate(`/campaigns/${id}`, sent) }} />}
    </Page>
  )
}

export function CampaignPage() {
  const me = useMe()
  const { id } = useParams()
  const { campaigns = [], collabs, briefs } = useData()
  const { act } = useStore()
  const navigate = useNavigate()
  const [open, setOpen] = useState<'change' | 'remove' | null>(null)
  const x = campaigns.find(item => item.id === id)
  if (me.role !== 'brand') return <BrandsOnly />
  if (!x) return <Empty level={1} title="We can’t find that campaign"><Link to="/campaigns" className="btn solid">See your campaigns</Link></Empty>
  const p = progress(x, collabs)
  const own = briefs.filter(b => x.briefIds.includes(b.id))
  const tiles: [string, string][] = [
    ['Agreed', money(p.committed, x.currency)], ['Confirmed as paid', money(p.confirmed, x.currency)], ['Finished', `${p.done} of ${p.live}`],
    ...(p.posts ? [['Views', big(p.views)], ['Likes', big(p.likes)], ['Comments', big(p.comments)]] as [string, string][] : []),
  ]
  return (
    <Page title={x.name} aside={<div className="row"><Button look="line" onClick={() => setOpen('change')}>Change</Button><Button look="quiet" onClick={() => setOpen('remove')}>Remove</Button></div>}>
      <CallTabs />
      <Budget campaign={x} />
      <section className="totals campaign-totals" aria-label="So far"><dl>{tiles.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>
      {p.otherCurrency > 0 && <p className="hint">{count(p.otherCurrency, 'project')} in another currency {p.otherCurrency === 1 ? 'isn’t' : 'aren’t'} in these totals.</p>}
      {p.posts > 0 && <p className="hint">From {count(p.posts, 'post')}. Creators enter some figures themselves. Each project shows where its numbers came from.</p>}
      <section className="campaign-part" aria-labelledby="projects-title">
        <h2 id="projects-title">Projects</h2>
        {p.all.length ? <ul>{p.all.map(c => <CollabRow key={c.id} c={c} me={me} />)}</ul> : <p className="note">No projects yet. Use Change to add some, or tick a brief to count everyone who applies.</p>}
      </section>
      {own.length > 0 && <section className="campaign-part" aria-labelledby="briefs-title"><h2 id="briefs-title">Briefs</h2><ul className="brief-list">{own.map(b => <BriefRow key={b.id} b={b} level={3} />)}</ul></section>}
      {open === 'change' && <CampaignForm from={x} onClose={() => setOpen(null)} />}
      {open === 'remove' && (
        <Dialog title="Remove this campaign?" onClose={() => setOpen(null)}>
          <p>Only the grouping goes. Your briefs, projects and records stay as they are.</p>
          <div className="row">
            <Button onClick={async () => { if (await act(() => api.deleteCampaign(x.id), 'Campaign removed')) await navigate('/campaigns') }}>Yes, remove</Button>
            <Button look="line" onClick={() => setOpen(null)}>Keep it</Button>
          </div>
        </Dialog>
      )}
    </Page>
  )
}
