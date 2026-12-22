import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import type { Brief, Collab, Profile } from '../../../shared/contracts.ts'
import { perspective, statusLine } from '../lib/collab.ts'
import { ago, count, day, place, reward } from '../lib/format.ts'
import { matches, reasons } from '../lib/match.ts'
import { useData, useMe, useStore } from '../lib/store.tsx'
import { Face, nameOf, SaveButton } from './people.tsx'
import { Signals, signalNames } from './signals.tsx'
import { Button, Choice, Dialog, Form, Text } from './ui.tsx'

type Row = { c: Collab, p: Profile | undefined, name: string }
type Show = 'all' | 'short' | 'you' | 'agreed'
const MOST = 4

/** Offers side by side, in the same order for everyone. */
function Compare({ b, rows, onClose }: { b: Brief, rows: Row[], onClose: () => void }) {
  const lines: [string, (row: Row) => string | undefined][] = [
    ['Asking for', ({ c }) => reward(c.terms)],
    ['Paid', ({ c }) => c.terms.payment],
    ['Would make', ({ c }) => c.terms.work],
    ['Usage', ({ c }) => c.terms.rights],
    ['Due', ({ c }) => day(c.terms.due)],
    ['Revisions', ({ c }) => c.terms.mode === 'gift' ? undefined : count(c.terms.revisions, 'round')],
    ['Based in', ({ p }) => p && place(p)],
    ['Speaks', ({ p }) => p?.languages.join(', ')],
    ['Finished here', ({ p }) => p?.completed ? count(p.completed, 'project') : undefined],
    ['Known for', ({ p }) => p?.signals?.map(s => signalNames[s]).join(', ')],
    ['Fits because', ({ p }) => p && reasons(b, p).join(', ')],
  ]
  return (
    <Dialog title="Side by side" className="roomy wide" onClose={onClose}>
      <div className="compare" role="region" aria-label="Comparison" tabIndex={0}>
        <table>
          <thead><tr><td />{rows.map(({ c, p, name }) => <th key={c.id} scope="col"><Face p={p} />{name}</th>)}</tr></thead>
          <tbody>
            {lines.map(([label, read]) => {
              const values = rows.map(read)
              return values.some(Boolean) && <tr key={label}><th scope="row">{label}</th>{values.map((v, i) => <td key={rows[i].c.id}>{v || <span className="sr">Not listed</span>}</td>)}</tr>
            })}
          </tbody>
        </table>
      </div>
    </Dialog>
  )
}

function Reply({ rows, decline, onClose }: { rows: Row[], decline: boolean, onClose: (sent: string[]) => void }) {
  const { run, say } = useStore()
  const [text, setText] = useState('')
  const [tried, setTried] = useState(false)
  const [sent, setSent] = useState<string[]>([])
  const left = rows.filter(r => !sent.includes(r.c.id))
  const missing = !decline && !text.trim()
  const submit = async () => {
    setTried(true)
    if (missing) return false as const
    const done = [...sent]
    for (const { c, name } of left) {
      const note = text.trim()
      const result = await run(() => api.decide(c.id, { action: decline ? 'decline' : 'message', version: c.version, ...note && { text: note } }))
      if (!result.ok) {
        setSent(done)
        // Names who was reached, so nobody is written to twice.
        return `${done.length ? `Sent to ${done.length} of ${rows.length}. ` : ''}${name} wasn’t reached: ${result.message}`
      }
      done.push(c.id)
    }
    say(decline ? `Declined ${count(rows.length, 'application')}` : `Sent to ${count(rows.length, 'person', 'people')}`)
    onClose(done)
    return null
  }
  return (
    <Dialog title={decline ? `Decline ${count(rows.length, 'application')}?` : `Write to ${count(rows.length, 'person', 'people')}`} onClose={() => onClose(sent)} unsaved={!!text.trim()}>
      <p>{decline ? 'Each person sees that you passed, and this note if you add one. It ends those conversations.' : 'Each person gets this in their own conversation. They won’t see who else you wrote to.'}</p>
      <p className="hint">{rows.map(r => r.name).join(', ')}</p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            <Text label={decline ? 'Note (optional)' : 'Message'} rows={4} max={1500} value={text} onChange={setText} error={tried && missing ? 'Write something first.' : undefined} />
            <Button type="submit" busy={busy}>{decline ? 'Decline' : 'Send'}</Button>
          </>
        )}
      </Form>
    </Dialog>
  )
}

export function Applicants({ b }: { b: Brief }) {
  const me = useMe()
  const { collabs, saved, profiles } = useData()
  const [show, setShow] = useState<Show>('all')
  const [picked, setPicked] = useState<string[]>([])
  const [open, setOpen] = useState<'compare' | 'decline' | 'message' | null>(null)
  const all = collabs.filter(c => c.briefId === b.id)
  const can = (c: Collab) => perspective(c, me.id).can
  const lists: Record<Show, Collab[]> = {
    all, short: all.filter(c => saved.includes(c.id)), you: all.filter(c => can(c).decline), agreed: all.filter(c => can(c).message),
  }
  if (!all.length) return <p className="note">No applications yet. Share the link to bring people in.</p>
  const rows = lists[show].map(c => {
    const p = profiles.find(x => x.id === perspective(c, me.id).otherId)
    return { c, p, name: p?.name ?? 'A creator' }
  })
  // Hidden rows are never acted on, whatever was ticked before the list changed.
  const chosen = rows.filter(r => picked.includes(r.c.id))
  const every = (ok: (c: Collab) => boolean) => chosen.length > 0 && chosen.every(r => ok(r.c))
  return (
    <>
      <Choice
        legend="Show applicants" hideLegend look="pills" value={show} onChange={setShow}
        options={[
          { value: 'all', label: `All (${all.length})` }, { value: 'short', label: `Shortlisted (${lists.short.length})` },
          { value: 'you', label: `To answer (${lists.you.length})` }, { value: 'agreed', label: `Agreed (${lists.agreed.length})` },
        ]}
      />
      {rows.length
        ? (
          <ul className="applicants" aria-label="Applicants">
            {rows.map(({ c, p, name }) => {
              const view = perspective(c, me.id)
              const note = c.history.find(h => h.action === 'propose')?.text
              const why = p ? reasons(b, p) : []
              return (
                <li key={c.id}>
                  <label className="pick">
                    {all.length > 1 && <input type="checkbox" aria-label={`Select ${name}`} checked={picked.includes(c.id)} onChange={e => setPicked(old => e.target.checked ? [...old, c.id] : old.filter(x => x !== c.id))} />}
                    <Face p={p} />
                  </label>
                  <div>
                    <h3>{p?.published ? <Link to={`/p/${p.handle}`}>{name}</Link> : name}</h3>
                    {note && <p className="clamp">{note}</p>}
                    <p className="meta">{reward(c.terms)}, {statusLine(c, view, nameOf(p)).toLowerCase()}, {ago(c.updatedAt)}</p>
                    {why.length > 0 && <p className="meta">{why.join(' / ')}</p>}
                    <Signals p={p} />
                  </div>
                  <SaveButton id={c.id} name={name} shortlist />
                  <Link to={`/inbox/${c.id}`} className="btn line small" aria-label={`Review ${name}`}>Review</Link>
                </li>
              )
            })}
          </ul>
        )
        : <p className="note">{show === 'short' ? 'No one shortlisted yet. Use the bookmark next to a name. Only you can see it.' : show === 'you' ? 'Everyone has an answer.' : 'No one agreed yet.'}</p>}
      {all.length > 1 && (
        <div className="picked" role="group" aria-label="Selected applicants">
          <p role="status">{chosen.length ? `${chosen.length} selected` : 'Select people to compare them or answer together.'}</p>
          {chosen.length > 1 && chosen.length <= MOST && <Button look="line" className="small" onClick={() => setOpen('compare')}>Compare</Button>}
          {chosen.length > MOST && <p className="hint">Compare up to {MOST} at a time.</p>}
          {every(c => can(c).decline) && <Button look="line" className="small" onClick={() => setOpen('decline')}>Decline</Button>}
          {every(c => can(c).message) && <Button look="line" className="small" onClick={() => setOpen('message')}>Message</Button>}
        </div>
      )}
      {open === 'compare' && <Compare b={b} rows={chosen} onClose={() => setOpen(null)} />}
      {(open === 'decline' || open === 'message') && <ReplyFor key={open} rows={chosen} decline={open === 'decline'} onClose={() => { setOpen(null); setPicked([]) }} />}
    </>
  )
}

/** Keeps the list as it was when the dialog opened, while each answer changes the one behind it. */
function ReplyFor({ rows, ...rest }: { rows: Row[], decline: boolean, onClose: () => void }) {
  const [fixed] = useState(rows)
  return <Reply rows={fixed} {...rest} />
}

/** People to ask, with the reasons in words. */
export function Fits({ b }: { b: Brief }) {
  const { profiles, collabs, blocked } = useData()
  const skip = new Set([...blocked, ...collabs.filter(c => c.briefId === b.id).map(c => c.makerId)])
  const found = matches(b, profiles, skip)
  if (!found.length) return null
  return (
    <section aria-labelledby="fits-title">
      <h2 id="fits-title">Creators who fit</h2>
      <p className="hint">From what they say on their own profiles. Asking someone starts with this brief’s terms.</p>
      <ul className="applicants fits">
        {found.map(({ p, reasons: why }) => (
          <li key={p.id}>
            <Face p={p} />
            <div>
              <h3><Link to={`/p/${p.handle}`}>{p.name}</Link></h3>
              <p className="meta">{why.join(' / ')}</p>
            </div>
            <SaveButton id={p.id} name={p.name} />
            <Link to={`/propose/${p.handle}?brief=${b.id}`} className="btn line small" aria-label={`Ask ${p.name}`}>Ask</Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
