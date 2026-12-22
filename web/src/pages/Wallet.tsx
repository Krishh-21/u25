import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDownLeft, ArrowUpRight, Download } from 'lucide-react'
import { Page } from '../components/layout.tsx'
import { Button, Choice, Empty } from '../components/ui.tsx'
import { day, indiaToday, money } from '../lib/format.ts'
import { useData, useMe } from '../lib/store.tsx'
import { ledger, statement, stateText, totals } from '../lib/wallet.ts'
import type { Entry, EntryState } from '../lib/wallet.ts'

function Totals({ title, entries, labels }: { title: string, entries: Entry[], labels: [EntryState, string][] }) {
  const cash = entries.filter(e => e.fee !== null)
  if (!cash.length) return null
  return (
    <section className="totals" aria-label={title}>
      <h2>{title}</h2>
      <dl>
        {labels.map(([state, label]) => {
          const sums = totals(cash, state)
          return (
            <div key={state} className={state}>
              <dt>{label}</dt>
              {sums.length ? sums.map(([currency, sum]) => <dd key={currency}>{money(sum, currency)}</dd>) : <dd className="none">None</dd>}
            </div>
          )
        })}
      </dl>
    </section>
  )
}

export default function Wallet() {
  const me = useMe()
  const { collabs, profiles, site, payoutLinked } = useData()
  const [show, setShow] = useState<'all' | 'waiting' | 'confirmed'>('all')
  const all = ledger(collabs, me.id)
  const list = all.filter(e => show === 'all' || e.state === show)
  const nameFor = (id: string) => profiles.find(p => p.id === id)?.name ?? 'A member'
  const hosted = !!site && site.payments !== 'off'
  const save = () => {
    const url = URL.createObjectURL(new Blob([statement(all, nameFor)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `featfolk-wallet-${indiaToday()}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <Page
      title="Wallet" className="wallet"
      intro={hosted ? 'What you’ve agreed and confirmed. Featfolk doesn’t hold or guarantee money.' : 'What you’ve agreed and confirmed. Payments happen outside Featfolk, so there’s no balance here.'}
      aside={all.length > 0 && <Button look="line" onClick={save}><Download aria-hidden />Download as CSV</Button>}
    >
      {hosted && me.role === 'creator' && !me.demo && (
        <p className="note">{payoutLinked ? 'Your payout account is linked, so eligible fees can be paid through hosted checkout.' : <>Your payout account isn’t linked yet. <Link to="/support">Ask support</Link> to set it up.</>}</p>
      )}
      {!all.length
        ? (
          <Empty title="Nothing agreed yet">
            <p>Once terms are accepted, the fee or perk shows up here, along with whether it’s been confirmed.</p>
            <Link to={me.role === 'brand' ? '/creators' : '/briefs'} className="btn solid">{me.role === 'brand' ? 'Find creators' : 'See casting calls'}</Link>
          </Empty>
        )
        : (
          <>
            <Totals title="Coming in" entries={all.filter(e => e.incoming)} labels={[['confirmed', 'Received'], ['waiting', 'Waiting for'], ['ahead', 'Agreed, in progress']]} />
            <Totals title="Going out" entries={all.filter(e => !e.incoming)} labels={[['confirmed', 'Paid and confirmed'], ['waiting', 'Not confirmed'], ['ahead', 'Agreed, in progress']]} />
            <section className="entries" aria-labelledby="entries-title">
              <h2 id="entries-title">Every fee and perk</h2>
              <Choice
                legend="Show" hideLegend look="pills" value={show} onChange={setShow}
                options={[{ value: 'all', label: 'All' }, { value: 'waiting', label: 'Not confirmed' }, { value: 'confirmed', label: 'Confirmed' }]}
              />
              {list.length
                ? (
                  <ul>
                    {list.map(e => (
                      <li key={e.key} className="entry-row">
                        <span className={e.incoming ? 'way in' : 'way'}>{e.incoming ? <ArrowDownLeft aria-hidden /> : <ArrowUpRight aria-hidden />}<span className="sr">{e.incoming ? 'Coming in' : 'Going out'}</span></span>
                        <div>
                          <Link to={`/inbox/${e.c.id}`} className="cover">{e.c.title}</Link>
                          <p>{e.incoming ? 'From' : 'To'} {nameFor(e.otherId)}</p>
                        </div>
                        <div className="entry-sum">
                          <b>{e.fee === null ? e.c.terms.mode === 'gift' ? 'Gift' : 'Perk' : money(e.fee, e.c.terms.currency)}</b>
                          <p>{stateText(e)}, {e.state === 'ahead' || e.state === 'waiting' ? 'due' : 'on'} {day(e.state === 'confirmed' || e.state === 'returned' ? indiaToday(Date.parse(e.at)) : e.at)}{e.test && '. Test payment, no real money'}</p>
                          {e.fee === null && <p className="clamp">{e.c.terms.perk}</p>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )
                : <p className="note">Nothing here right now.</p>}
            </section>
          </>
        )}
    </Page>
  )
}
