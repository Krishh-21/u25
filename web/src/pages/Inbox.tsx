import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, CalendarPlus, Printer, Search } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import type { Collab, HistoryItem, Profile } from '../../../shared/contracts.ts'
import { ActionDialog } from '../components/actions.tsx'
import type { Open } from '../components/actions.tsx'
import { useTitle } from '../components/layout.tsx'
import { CollabRow, Face, nameOf, SampleNotice } from '../components/people.tsx'
import { Drafts } from '../components/drafts.tsx'
import { FeePayment, FeeRecord } from '../components/payment.tsx'
import { Results } from '../components/results.tsx'
import { Safety } from '../components/Safety.tsx'
import { DealSheet, Disclosure } from '../components/terms.tsx'
import { Button, Choice, Empty, Form, Text, UnsavedGuard } from '../components/ui.tsx'
import { feeOver } from '../lib/checkout.ts'
import { perspective, statusLine } from '../lib/collab.ts'
import type { Bucket, Perspective } from '../lib/collab.ts'
import { ago, day, hasCash, indiaToday, moment, reward, safeUrl } from '../lib/format.ts'
import { useT } from '../lib/language.tsx'
import { useData, useMe, useStore } from '../lib/store.tsx'
import { Stars } from './Profile.tsx'

const groups: [Bucket, string][] = [['you', 'Your move'], ['going', 'In progress'], ['waiting', 'Waiting on them'], ['past', 'Past']]

export default function InboxPage() {
  const { id } = useParams()
  const me = useMe()
  const { collabs, profiles } = useData()
  const [query, setQuery] = useState('')
  const t = useT()
  const chosen = collabs.find(c => c.id === id)
  const [picked, setPicked] = useState<'open' | 'past' | null>(null)
  const bucket = (c: Collab) => perspective(c, me.id).bucket
  const show = picked ?? (chosen && bucket(chosen) === 'past' ? 'past' : 'open')
  useTitle(chosen?.title ?? 'Messages')
  const wanted = id ? '' : query.trim().toLowerCase()
  const mentions = (c: Collab) => [c.title, profiles.find(p => p.id === perspective(c, me.id).otherId)?.name, ...c.history.map(h => h.text)]
    .some(text => text?.toLowerCase().includes(wanted))
  const list = collabs.filter(c => wanted ? mentions(c) : (bucket(c) === 'past') === (show === 'past'))
  const past = collabs.filter(c => bucket(c) === 'past').length
  if (!id && !collabs.length) {
    return (
      <Empty level={1} title="Nothing here yet">
        <p>{me.role === 'creator' ? 'Pitch someone, or apply to a brief. Replies and terms land here.' : 'Make a creator an offer, or post a brief. Replies land here.'}</p>
        <div className="row"><Link to="/creators" className="btn solid">Find a creator</Link><Link to="/briefs" className="btn line">See briefs</Link></div>
      </Empty>
    )
  }
  return (
    <div className={`inbox ${id ? 'with-thread' : ''}`}>
      <div className="inbox-list">
        {id ? <h2>{t('Messages')}</h2> : <h1>{t('Messages')}</h1>}
        {!id && (
          <label className="find">
            <span className="sr">Search messages</span><Search aria-hidden />
            <input type="search" placeholder="Search people, projects or messages" value={query} onChange={e => setQuery(e.target.value)} />
          </label>
        )}
        {!wanted && (
          <Choice
            legend="Show" hideLegend look="pills" value={show} onChange={setPicked}
            options={[{ value: 'open', label: `Open (${collabs.length - past})` }, { value: 'past', label: `Past (${past})` }]}
          />
        )}
        {groups.map(([key, title]) => {
          const rows = list.filter(c => bucket(c) === key)
          return rows.length > 0 && (
            <section key={key} aria-label={title}>
              {(key !== 'past' || wanted) && <p className="group">{t(title)}</p>}
              <ul>{rows.map(c => <CollabRow key={c.id} c={c} me={me} brief={!!id} current={c.id === id} />)}</ul>
            </section>
          )
        })}
        {!list.length && <p className="note" role={wanted ? 'status' : undefined}>{wanted ? 'No conversation matches that.' : show === 'open' ? 'No open conversations.' : 'Finished and declined offers will be kept here.'}</p>}
      </div>
      {id && (chosen
        ? <Thread key={chosen.id} c={chosen} me={me} />
        : (
          <Empty level={1} title="We can’t find that conversation">
            <p>It may belong to another account.</p>
            <Link to="/inbox" className="btn solid">Back to messages</Link>
          </Empty>
        ))}
    </div>
  )
}

/** One sentence on what just happened or what is holding things up. */
function standing(c: Collab, view: Perspective, me: Profile, other: string) {
  const mine = c.proposerId === me.id
  if (c.closedByOperator) return ''
  if (c.blocked) return 'Contact is paused. This project is read-only.'
  if (c.stage === 'declined') return `${mine ? other : 'You'} declined this offer.`
  if (c.stage === 'withdrawn') return `${mine ? 'You' : other} withdrew this offer.`
  if (c.stage === 'cancelled') return 'You both agreed to stop.'
  if (view.expired) return view.can.counter ? 'Counter with a new date to keep it going.' : `${other} can counter with a new date, or you can withdraw.`
  if (c.cancelBy) return view.can.cancelAnswer ? 'Work is paused until you answer.' : 'Work is paused until they answer.'
  const { cash, perk } = view.owed
  if (c.stage === 'completed' && (cash || perk)) {
    if (view.isMaker) return `Confirm ${cash ? 'what you’ve received' : 'the perk once you have it'}, so you both have a record.`
    const what = cash && perk ? 'The payment and the perk are' : cash ? 'The payment is' : 'The perk is'
    return `${what} waiting for ${other} to confirm.`
  }
  return ''
}

function Thread({ c, me }: { c: Collab, me: Profile }) {
  const t = useT()
  const { profiles, briefs, site } = useData()
  const { run, act } = useStore()
  const [open, setOpen] = useState<Open | null>(null)
  const view = perspective(c, me.id)
  const { can, gift } = view
  const { mode } = c.terms
  const other = profiles.find(p => p.id === view.otherId)
  const name = nameOf(other)
  const names = view.isMaker ? { maker: 'You', payer: name } : { maker: name, payer: 'You' }
  const versions = c.history.filter(h => h.terms)
  const from = briefs.find(b => b.id === c.briefId)
  const agreed = c.history.find(h => h.action === 'accept')
  const sheet = agreed ? 'Agreed terms' : 'Terms on the table'

  useEffect(() => {
    if (c.unread) void run(() => api.read(c.id, c.version))
  }, [c.unread, c.id, c.version, run])

  const frozen = c.blocked && (c.stage === 'active' || c.stage === 'submitted')
  const note = standing(c, view, me, name)
  const steps: [when: boolean, action: Open, text: string, look: 'accent' | 'line' | 'quiet'][] = [
    [can.accept, 'accept', 'Accept', 'accent'],
    [can.counter, 'counter', 'Counter', 'line'],
    [can.decline, 'decline', 'Decline', 'quiet'],
    [can.withdraw, 'withdraw', 'Withdraw', 'line'],
    [can.cancelAnswer, 'cancel-accept', 'Agree to cancel', 'line'],
    [can.submit, 'submit', 'Share the work', 'accent'],
    [can.complete, 'complete', 'Approve work', 'accent'],
    [can.revise, 'revise', 'Ask for changes', 'line'],
    [can.cash, 'cash-received', 'I received the payment', 'line'],
    [can.perk, 'perk-received', gift ? 'I received the gift' : 'I received the perk', gift ? 'accent' : 'line'],
    [can.review, 'review', 'Leave a review', 'line'],
    [can.cancelRequest, 'cancel-request', 'Ask to cancel', 'quiet'],
  ]
  const receipts = agreed ? [
    `Agreed ${moment(agreed.at)}, version ${versions.length}`,
    !gift && `${c.revisionsUsed} of ${c.terms.revisions} revisions used`,
    hasCash(mode) && (c.cashReceived || !feeOver(c.payment)) && (c.cashReceived ? 'Payment confirmed by the maker' : 'Payment not confirmed'),
    view.owed.perk && `${gift ? 'Gift' : 'Perk'} not confirmed`,
    c.perkReceived && `${gift ? 'Gift' : 'Perk'} confirmed as received`,
  ].filter(x => typeof x === 'string') : []
  return (
    <article className="thread">
      <header>
        <Link to="/inbox" className="icon-btn back" aria-label="Back to messages"><ArrowLeft aria-hidden /></Link>
        <div>
          <h1>{c.title}</h1>
          <p>
            With {other?.published ? <Link to={`/p/${other.handle}`}>{other.name}</Link> : other?.name ?? 'a member'}
            {from && <> for the brief <Link to={`/briefs/${from.id}`}>{from.title}</Link></>}
          </p>
        </div>
        <button type="button" className="icon-btn" aria-label="Print or save this record" title="Print or save this record" onClick={() => window.print()}><Printer aria-hidden /></button>
        {other && <Safety p={other} collabId={c.id} />}
      </header>
      <div className="thread-body">
        <div className="thread-main">
          <section className={`move ${view.bucket}`} aria-label="Where things stand">
            <h2>{statusLine(c, view, name, t)}</h2>
            {note && <p>{note}</p>}
            {site && frozen && <p>If you can’t settle it between you, report the project. {site.operator} can review it and close it.</p>}
            <div className="row">
              {can.cancelAnswer && <Button onClick={() => act(() => api.decide(c.id, { action: 'cancel-reject', version: c.version }))}>Keep going</Button>}
              {steps.map(([when, action, text, look]) => when && <Button key={action} look={look} onClick={() => setOpen(action)}>{text}</Button>)}
              {c.stage === 'completed' && !c.blocked && other?.published && other.available && <Link to={`/propose/${other.handle}?again=${c.id}`} className="btn line">{t('Work together again')}</Link>}
              {site && frozen && other && <Safety p={other} collabId={c.id} inline />}
            </div>
          </section>
          {site && agreed && <FeePayment c={c} site={site} view={view} other={other} />}
          <Drafts c={c} me={me} other={other} isMaker={view.isMaker} />
          <Results c={c} isMaker={view.isMaker} />
          <section aria-label="History">
            <ol className="timeline">
              {c.history.map((h, i) => <Event key={i} h={h} versions={versions} waiting={h.action === 'review' && h.actorId === me.id && c.history.filter(x => x.action === 'review').length < 2} p={h.actorId === me.id ? me : other} mine={h.actorId === me.id} names={names} />)}
            </ol>
          </section>
          {can.message && <Composer c={c} me={me} other={other} />}
          {c.stage === 'pending' && !c.blocked && <p className="hint">Messages open once the terms are accepted.</p>}
        </div>
        <aside className="thread-terms">
          <h2>{t(agreed ? 'What you agreed' : 'The offer')}</h2>
          <DealSheet terms={c.terms} before={agreed ? undefined : versions.at(-2)?.terms} {...names} label={sheet} />
          {!site && receipts.length > 0 && <ul className="receipts">{receipts.map(text => <li key={text}>{text}</li>)}</ul>}
          {(c.stage === 'active' || c.stage === 'submitted') && !c.blocked && (
            <div className="calendar">
              <a href={api.calendarUrl(c.id)} download className="btn line"><CalendarPlus aria-hidden /> Add due date to calendar</a>
              <p className="hint">Downloads a file with the title and date only. It won’t change if the project does.</p>
            </div>
          )}
          {mode !== 'unpaid' && (c.terms.posting || gift) && <Disclosure />}
          {site && <FeeRecord c={c} site={site} view={view} other={other} me={me} />}
        </aside>
      </div>
      {open && <ActionDialog action={open} c={c} me={me} other={other} onClose={() => setOpen(null)} />}
    </article>
  )
}

const verbs: Record<HistoryItem['action'], string> = {
  propose: 'sent the offer', counter: 'countered', accept: 'accepted the terms', decline: 'declined', withdraw: 'withdrew the offer', message: '',
  submit: 'shared the work', revise: 'asked for changes', complete: 'approved the work', 'cash-received': 'confirmed the payment arrived',
  'perk-received': 'confirmed it arrived', 'cancel-request': 'asked to cancel', 'cancel-accept': 'agreed to cancel', 'cancel-reject': 'chose to keep going',
  review: 'left a review',
}

/** Two weeks after a review is written, it opens whether or not the other one is in. */
const opens = (at: string) => indiaToday(Date.parse(at) + 14 * 86_400_000)

function Event({ h, versions, mine, p, names, waiting }: {
  waiting: boolean,
  h: HistoryItem, versions: HistoryItem[], mine: boolean, p: Profile | undefined, names: { maker: string, payer: string }
}) {
  const url = safeUrl(h.url)
  const n = versions.indexOf(h)
  return (
    <li className={`${h.action === 'message' ? 'message' : 'event'} ${mine ? 'mine' : ''}`}>
      <Face p={p} />
      <div>
        <p className="meta"><b>{mine ? 'You' : nameOf(p)}</b> {verbs[h.action]} <time dateTime={h.at} title={moment(h.at)}>{ago(h.at)}</time></p>
        {h.sealed && <p className="hint">Write yours to read it. Otherwise it opens on {day(opens(h.at))}, and reviews close.</p>}
        {waiting && opens(h.at) > indiaToday() && <p className="hint">Only you can see this until {names.maker === 'You' ? names.payer : names.maker} writes one too, or until {day(opens(h.at))}.</p>}
        {h.stars && <Stars n={h.stars} />}
        {h.text && <p className="said">{h.text}</p>}
        {url && <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="work-link">{url} <ArrowUpRight aria-hidden /></a>}
        {h.terms && versions.length > 1 && (
          <details>
            <summary>Version {n + 1}: {reward(h.terms)}</summary>
            <DealSheet terms={h.terms} before={versions[n - 1]?.terms} {...names} label={`Terms, version ${n + 1}`} />
          </details>
        )}
      </div>
    </li>
  )
}

function Composer({ c, me, other }: { c: Collab, me: Profile, other: Profile | undefined }) {
  const { run } = useStore()
  const [text, setText] = useState('')
  const [tried, setTried] = useState(false)
  const send = async () => {
    setTried(true)
    if (!text.trim()) return false as const
    const result = await run(() => api.decide(c.id, { action: 'message', version: c.version, text: text.trim() }))
    if (!result.ok) return result.message
    setText('')
    setTried(false)
    return null
  }
  return (
    <Form onSubmit={send} className="composer">
      {busy => (
        <>
          <UnsavedGuard when={!!text.trim()} title="Leave without sending?" body="Your message hasn’t been sent." stay="Keep writing" />
          <Text label="Message" rows={2} max={1500} value={text} onChange={setText} error={tried && !text.trim() ? 'Write something first.' : undefined} />
          <div className="row"><SampleNotice people={[me, other]} /><Button type="submit" busy={busy}>Send</Button></div>
        </>
      )}
    </Form>
  )
}
