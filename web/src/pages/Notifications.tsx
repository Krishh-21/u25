import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock, LifeBuoy, Link2, ShieldCheck, WalletCards } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import type { Notice, NoticeKind } from '../../../shared/contracts.ts'
import { Page } from '../components/layout.tsx'
import { Face } from '../components/people.tsx'
import { Empty, Switch } from '../components/ui.tsx'
import { ago, moment } from '../lib/format.ts'
import { describe } from '../lib/notices.ts'
import { useData, useStore } from '../lib/store.tsx'

const icons: Partial<Record<NoticeKind, typeof Link2>> = {
  due: CalendarClock, payment: WalletCards, link: Link2, check: ShieldCheck, support: LifeBuoy, closed: LifeBuoy,
}

function NoticeRow({ n, fresh }: { n: Notice, fresh: boolean }) {
  const data = useData()
  const { text, about, to } = describe(n, data)
  const Icon = icons[n.kind]
  return (
    <li className={`notice ${fresh ? 'fresh' : ''}`}>
      {Icon ? <span className="notice-icon"><Icon aria-hidden /></span> : <Face p={data.profiles.find(p => p.id === n.actorId)} />}
      <div>
        <Link to={to} className="cover">{text}{fresh && <span className="sr">, new</span>}</Link>
        <p>{about}</p>
      </div>
      <time className="meta" dateTime={n.at} title={moment(n.at)}>{ago(n.at)}</time>
    </li>
  )
}

export default function Notifications() {
  const { notices = [], noticePrefs } = useData()
  const { run, act } = useStore()
  // Opening the page reads everything. What was new keeps its mark until they leave.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const unread = notices.filter(n => !n.read)
  if (unread.some(n => !fresh.has(n.id))) setFresh(new Set([...fresh, ...unread.map(n => n.id)]))
  const through = unread.length ? notices[0].at : undefined
  useEffect(() => { if (through) void run(() => api.readNotices(through)) }, [through, run])
  const set = async (change: Partial<NonNullable<typeof noticePrefs>>) => {
    if (!noticePrefs) return
    setBusy(true)
    await act(() => api.noticePrefs({ ...noticePrefs, ...change }))
    setBusy(false)
  }
  const list = (title: string, items: Notice[], isNew: boolean) => items.length > 0 && (
    <section aria-label={title}>
      <h2>{title}</h2>
      <ul>{items.map(n => <NoticeRow key={n.id} n={n} fresh={isNew} />)}</ul>
    </section>
  )
  return (
    <Page title="Notifications" className="notices">
      <div className="notices-grid">
        <div>
          {!notices.length && <Empty title="Nothing new"><p>Offers, replies and due dates will show up here.</p></Empty>}
          {list('New', notices.filter(n => fresh.has(n.id)), true)}
          {list('Earlier', notices.filter(n => !fresh.has(n.id)), false)}
        </div>
        {noticePrefs && (
          <section className="notice-prefs" aria-labelledby="prefs-title">
            <h2 id="prefs-title">What to tell you about</h2>
            <Switch label="Due date reminders" note="Two days before, on the day, and if it’s late." checked={noticePrefs.reminders} disabled={busy} onChange={reminders => void set({ reminders })} />
            <Switch label="New casting calls" note="When a creator’s craft matches the call." checked={noticePrefs.calls} disabled={busy} onChange={calls => void set({ calls })} />
            {noticePrefs.email !== undefined && <Switch label="Email me too" note="At most one every three hours. It only says something is waiting, never what." checked={noticePrefs.email} disabled={busy} onChange={email => void set({ email })} />}
            <p className="hint">Offers, replies and messages always show here.{noticePrefs.email === undefined && ' You’ll see them while Featfolk is open.'}</p>
          </section>
        )}
      </div>
    </Page>
  )
}
