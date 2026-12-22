import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Collab, Profile } from '../../../shared/contracts.ts'
import { Page } from '../components/layout.tsx'
import { nameOf } from '../components/people.tsx'
import { Choice, Empty } from '../components/ui.tsx'
import { addMonths, bookings, longDay, monthName, schedule, shortMonth, weeks } from '../lib/calendar.ts'
import { perspective, statusLine } from '../lib/collab.ts'
import { count, indiaToday, reward } from '../lib/format.ts'
import { useData, useMe } from '../lib/store.tsx'

function BookingRow({ c, me, late = false }: { c: Collab, me: Profile, late?: boolean }) {
  const { profiles } = useData()
  const view = perspective(c, me.id)
  const other = profiles.find(p => p.id === view.otherId)
  const { due } = c.terms
  return (
    <li className={`booking ${late ? 'late' : ''}`}>
      <time dateTime={due} className="booking-day"><b>{Number(due.slice(8))}</b> {shortMonth(due)}</time>
      <div>
        <Link to={`/inbox/${c.id}`} className="cover">{c.title}</Link>
        <p>{other?.name ?? 'A member'} / {statusLine(c, view, nameOf(other))}</p>
      </div>
      <p className="booking-reward">{reward(c.terms)}</p>
    </li>
  )
}

function Month({ month, onMonth, due, picked, onPick, today }: {
  month: string, onMonth: (month: string) => void, due: Map<string, number>, picked: string | null, onPick: (date: string | null) => void, today: string
}) {
  return (
    <section className="month" aria-label="Due dates">
      <div className="month-head">
        <h2 aria-live="polite">{monthName(month)}</h2>
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => onMonth(addMonths(month, -1))}><ChevronLeft aria-hidden /></button>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => onMonth(addMonths(month, 1))}><ChevronRight aria-hidden /></button>
      </div>
      <table>
        <thead>
          <tr>{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(d => <th key={d} scope="col"><span aria-hidden>{d[0]}</span><span className="sr">{d}</span></th>)}</tr>
        </thead>
        <tbody>
          {weeks(month).map((week, i) => (
            <tr key={i}>
              {week.map((date, j) => {
                const n = date ? due.get(date) : undefined
                return (
                  <td key={j} aria-current={date === today ? 'date' : undefined}>
                    {date && (n
                      ? <button type="button" aria-pressed={picked === date} aria-label={`${longDay(date)}, ${count(n, 'booking')}`} onClick={() => onPick(picked === date ? null : date)}>{Number(date.slice(8))}</button>
                      : <span>{Number(date.slice(8))}</span>)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

export default function Bookings() {
  const me = useMe()
  const { collabs } = useData()
  const today = indiaToday()
  const { ahead, past } = bookings(collabs)
  const [show, setShow] = useState<'ahead' | 'past'>('ahead')
  const [picked, setPicked] = useState<string | null>(null)
  const [month, setMonth] = useState((ahead.find(c => c.terms.due >= today)?.terms.due ?? today).slice(0, 7))
  const deciding = collabs.filter(c => perspective(c, me.id).can.decline).length
  const list = show === 'ahead' ? ahead : past
  const due = new Map<string, number>()
  for (const c of list) due.set(c.terms.due, (due.get(c.terms.due) ?? 0) + 1)
  // A project can change while a day is picked. Then the whole list comes back.
  const day = picked && due.has(picked) ? picked : null
  const { late, soon, later } = schedule(ahead, today)
  const group = (title: string, items: Collab[], isLate = false) => items.length > 0 && (
    <section key={title} aria-label={title}>
      <h2>{title}</h2>
      <ul>{items.map(c => <BookingRow key={c.id} c={c} me={me} late={isLate} />)}</ul>
    </section>
  )
  return (
    <Page title="Bookings" intro="Projects you’ve both agreed to, by due date." className="bookings">
      {deciding > 0 && <p className="note">{count(deciding, 'offer')} {deciding === 1 ? 'needs' : 'need'} your answer. <Link to="/inbox">Go to messages</Link></p>}
      {!ahead.length && !past.length
        ? (
          <Empty title="No bookings yet">
            <p>When you and someone else agree on terms, the project appears here with its due date.</p>
            <div className="row">
              <Link to={me.role === 'brand' ? '/creators' : '/briefs'} className="btn solid">{me.role === 'brand' ? 'Find creators' : 'See casting calls'}</Link>
              <Link to={me.role === 'brand' ? '/briefs/new' : '/creators'} className="btn line">{me.role === 'brand' ? 'Post a call' : 'Find someone'}</Link>
            </div>
          </Empty>
        )
        : (
          <div className="bookings-grid">
            <div className="agenda">
              <Choice
                legend="Show" hideLegend look="pills" value={show} onChange={next => { setShow(next); setPicked(null) }}
                options={[{ value: 'ahead', label: `Coming up (${ahead.length})` }, { value: 'past', label: `Past (${past.length})` }]}
              />
              {day
                ? <>{group(longDay(day), list.filter(c => c.terms.due === day))}<button type="button" className="link" onClick={() => setPicked(null)}>Show every date</button></>
                : show === 'past' ? group('Finished or cancelled', past) : <>{group('Late', late, true)}{group('Next 7 days', soon)}{group('Later', later)}</>}
              {!list.length && <p className="note">{show === 'ahead' ? 'Nothing coming up.' : 'Finished and cancelled projects will be kept here.'}</p>}
            </div>
            <Month month={month} onMonth={setMonth} due={due} picked={day} onPick={setPicked} today={today} />
          </div>
        )}
    </Page>
  )
}
