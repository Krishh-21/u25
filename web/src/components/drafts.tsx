import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { ArrowUpRight, Check as Tick } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import type { Collab, Draft, DraftNote, Profile } from '../../../shared/contracts.ts'
import { clock, linkAt, seconds } from '../lib/clock.ts'
import { ago, count, moment, safeUrl } from '../lib/format.ts'
import { useT } from '../lib/language.tsx'
import { useStore } from '../lib/store.tsx'
import { nameOf, SampleNotice } from './people.tsx'
import { Button, Choice, Dialog, Form, Text, UnsavedGuard } from './ui.tsx'
import { Upload } from './Upload.tsx'

type People = { me: Profile, other: Profile | undefined }
type Spot = { x: number, y: number }

function ShareDraft({ c, me, other, onClose }: People & { c: Collab, onClose: () => void }) {
  const { run } = useStore()
  const [kind, setKind] = useState<'image' | 'link'>('image')
  const [title, setTitle] = useState('')
  const [image, setImage] = useState('')
  const [url, setUrl] = useState('')
  const [tried, setTried] = useState(false)
  const picture = kind === 'image'
  const errors = {
    title: title.trim() ? undefined : 'Give it a short name.',
    image: picture && !image ? 'Add a photo first.' : undefined,
    url: !picture && !safeUrl(url.trim()) ? 'Use a full link that starts with https://' : undefined,
  }
  const submit = async () => {
    setTried(true)
    if (Object.values(errors).some(Boolean)) return false as const
    const result = await run(() => api.shareDraft(c.id, { title: title.trim(), image: picture ? image : '', url: picture ? '' : url.trim() }), 'Draft shared')
    if (!result.ok) return result.message
    onClose()
    return null
  }
  return (
    <Dialog title="Share a draft" onClose={onClose} unsaved={!!(title.trim() || image || url.trim())}>
      <p>For early notes. It doesn’t count as handing over the work or use up a revision.</p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            <Text label="Name" value={title} max={80} placeholder="First edit" onChange={setTitle} error={tried ? errors.title : undefined} />
            <Choice legend="What is it?" look="pills" value={kind} onChange={setKind} options={[{ value: 'image', label: 'A photo' }, { value: 'link', label: 'A video or other link' }]} />
            {picture
              ? <><Upload label="Photo" shape="wide" value={image} onChange={setImage} />{tried && errors.image && <p className="error" role="alert">{errors.image}</p>}</>
              : <Text label="Link" type="url" max={500} placeholder="https://" value={url} onChange={setUrl} error={tried ? errors.url : undefined} hint="Check that they can open it." />}
            <SampleNotice people={[me, other]} />
            <Button type="submit" busy={busy}>Share draft</Button>
          </>
        )}
      </Form>
    </Dialog>
  )
}

const near = (n: number) => Math.min(100, Math.max(0, Math.round(n * 10) / 10))

function Note({ n, number, d, open, who }: { n: DraftNote, number?: number, d: Draft, open: boolean, who: string }) {
  const { act } = useStore()
  const [busy, setBusy] = useState(false)
  const url = safeUrl(d.url)
  const settle = async () => {
    setBusy(true)
    await act(() => api.settleNote(n.id, !n.done))
    setBusy(false)
  }
  return (
    <li className={n.done ? 'done' : undefined}>
      {number !== undefined && <span className="pin" aria-hidden>{number}</span>}
      <div>
        <p className="meta">
          <b>{who}</b>
          {number !== undefined && <span className="sr"> on spot {number}</span>}
          {n.seconds !== undefined && <> at {url ? <a href={linkAt(url, n.seconds)} target="_blank" rel="noopener noreferrer nofollow">{clock(n.seconds)}</a> : clock(n.seconds)}</>}
          {' '}<time dateTime={n.at} title={moment(n.at)}>{ago(n.at)}</time>
        </p>
        <p className="said">{n.text}</p>
      </div>
      {open
        ? <button type="button" className="tick" aria-label={`Sorted: ${n.text.slice(0, 60)}`} aria-pressed={n.done} disabled={busy} onClick={settle}><Tick aria-hidden />Sorted</button>
        : n.done && <span className="meta">Sorted</span>}
    </li>
  )
}

function DraftView({ d, me, other, open }: People & { d: Draft, open: boolean }) {
  const { run } = useStore()
  const [spot, setSpot] = useState<Spot | null>(null)
  const [text, setText] = useState('')
  const [at, setAt] = useState('')
  const [tried, setTried] = useState(false)
  const pinned = d.notes.filter(n => n.x !== undefined)
  const time = at.trim() ? seconds(at) : undefined
  const url = safeUrl(d.url)
  const errors = { text: text.trim() ? undefined : 'Write something first.', at: time === null ? 'Use minutes and seconds, like 1:05.' : undefined }
  const left = d.notes.filter(n => !n.done).length
  const submit = async () => {
    setTried(true)
    if (errors.text || errors.at) return false as const
    const result = await run(() => api.addNote(d.id, { text: text.trim(), ...spot, ...typeof time === 'number' && { seconds: time } }))
    if (!result.ok) return result.message
    setText('')
    setAt('')
    setSpot(null)
    setTried(false)
    return null
  }
  const move = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[e.key]
    if (!step || !spot) return
    e.preventDefault()
    setSpot({ x: near(spot.x + step[0]), y: near(spot.y + step[1]) })
  }
  const picture = <img src={d.image} alt={`Draft: ${d.title}`} />
  return (
    <li className="draft">
      <UnsavedGuard when={open && !!(text.trim() || at.trim())} title="Leave without sending?" body="Your note hasn’t been added." stay="Keep writing" />
      <div className="draft-head"><h3>{d.title}</h3><p className="meta">{ago(d.createdAt)}{d.notes.length > 0 && `, ${left ? count(left, 'note') + ' to sort' : 'all notes sorted'}`}</p></div>
      {d.image && (
        <div className="canvas">
          {open
            ? (
              <button
                type="button" aria-label={spot ? `Spot chosen on ${d.title}. Use the arrow keys to move it.` : `Choose a spot on ${d.title}`} onKeyDown={move}
                onClick={e => {
                  const box = e.currentTarget.getBoundingClientRect()
                  // A key press has no position, so it starts in the middle.
                  setSpot(e.detail === 0 ? spot ?? { x: 50, y: 50 } : { x: near((e.clientX - box.left) / box.width * 100), y: near((e.clientY - box.top) / box.height * 100) })
                }}
              >
                {picture}
              </button>
            )
            : picture}
          {pinned.map((n, i) => <span key={n.id} className={`pin ${n.done ? 'done' : ''}`} style={{ left: `${n.x}%`, top: `${n.y}%` }} aria-hidden>{i + 1}</span>)}
          {spot && <span className="pin new" style={{ left: `${spot.x}%`, top: `${spot.y}%` }} aria-hidden>+</span>}
        </div>
      )}
      {url && <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="work-link">{url} <ArrowUpRight aria-hidden /></a>}
      {d.notes.length > 0 && (
        <ul className="draft-notes" aria-label={`Notes on ${d.title}`}>
          {d.notes.map(n => <Note key={n.id} n={n} d={d} open={open} number={n.x === undefined ? undefined : pinned.indexOf(n) + 1} who={n.authorId === me.id ? 'You' : nameOf(other)} />)}
        </ul>
      )}
      {open && (
        <Form onSubmit={submit} className="note-form">
          {busy => (
            <>
              {d.image && <p className="hint" role="status">{spot ? <>Your note will point at the spot you chose. <button type="button" className="link" onClick={() => setSpot(null)}>Clear it</button></> : 'Press the photo to point at something, or leave a general note.'}</p>}
              <div className={d.image ? undefined : 'note-time'}>
                {!d.image && <Text label="Time" value={at} max={8} placeholder="0:14" onChange={setAt} error={tried ? errors.at : undefined} />}
                <Text label="Your note" value={text} max={600} onChange={setText} error={tried ? errors.text : undefined} />
              </div>
              <Button type="submit" look="line" className="small" busy={busy}>Add note</Button>
            </>
          )}
        </Form>
      )}
    </li>
  )
}

/** Early versions and notes on them, kept apart from the agreed hand-over. */
export function Drafts({ c, me, other, isMaker }: People & { c: Collab, isMaker: boolean }) {
  const t = useT()
  const [sharing, setSharing] = useState(false)
  const open = !c.blocked && (c.stage === 'active' || c.stage === 'submitted')
  const drafts = c.drafts ?? []
  if (c.terms.mode === 'gift' || !(drafts.length || (open && isMaker))) return null
  return (
    <section className="drafts" aria-labelledby="drafts-title">
      <div className="block-head"><h2 id="drafts-title">{t('Drafts')}</h2>{open && isMaker && <Button look="line" className="small" onClick={() => setSharing(true)}>Share a draft</Button>}</div>
      {drafts.length
        ? <ul>{drafts.map(d => <DraftView key={d.id} d={d} me={me} other={other} open={open} />)}</ul>
        : <p className="hint">Get notes on an early version before you hand over the work.</p>}
      {sharing && <ShareDraft c={c} me={me} other={other} onClose={() => setSharing(false)} />}
    </section>
  )
}
