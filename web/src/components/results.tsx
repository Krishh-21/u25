import { useState } from 'react'
import { api } from '../../../shared/api.ts'
import type { Collab, PostResult } from '../../../shared/contracts.ts'
import { day, host, safeUrl } from '../lib/format.ts'
import { useT } from '../lib/language.tsx'
import { useData, useStore } from '../lib/store.tsx'
import { Button, Dialog, differs, Form, Text } from './ui.tsx'

export const big = (n: number) => n.toLocaleString('en-IN')
const whole = (typed: string) => /^\d{1,12}$/.test(typed.replace(/[,\s]/g, '')) ? Number(typed.replace(/[,\s]/g, '')) : null
const isYouTube = (url: string) => /^((www|m)\.)?youtube\.com$|^youtu\.be$/.test(new URL(url).hostname)

function AddResult({ c, onClose }: { c: Collab, onClose: () => void }) {
  const { run } = useStore()
  const last = c.history.findLast(h => h.action === 'submit')?.url ?? ''
  const [start] = useState({ url: c.terms.posting && !c.results?.length ? last : '', views: '', likes: '', comments: '' })
  const [form, setForm] = useState(start)
  const [tried, setTried] = useState(false)
  const set = (part: Partial<typeof form>) => setForm(old => ({ ...old, ...part }))
  const number = (typed: string, needed: boolean) => (typed.trim() ? whole(typed) === null : needed) ? 'Use a whole number, like 12,500.' : undefined
  const errors = {
    url: safeUrl(form.url.trim()) ? undefined : 'Use a full link that starts with https://',
    views: number(form.views, true), likes: number(form.likes, false), comments: number(form.comments, false),
  }
  const submit = async () => {
    setTried(true)
    if (Object.values(errors).some(Boolean)) return false as const
    const optional = (key: 'likes' | 'comments') => form[key].trim() ? { [key]: whole(form[key])! } : {}
    const result = await run(() => api.addResult(c.id, { url: form.url.trim(), views: whole(form.views)!, ...optional('likes'), ...optional('comments') }), 'Results saved')
    if (!result.ok) return result.message
    onClose()
    return null
  }
  const shown: Partial<typeof errors> = tried ? errors : {}
  return (
    <Dialog title="How did it do?" onClose={onClose} unsaved={differs(form, start)}>
      <p>Copy the numbers from your app. Adding the same link again updates it. Only the two of you can see this.</p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            <Text label="Link to the post" type="url" max={500} placeholder="https://" value={form.url} onChange={url => set({ url })} error={shown.url} />
            <Text label="Views" inputMode="numeric" max={16} value={form.views} onChange={views => set({ views })} error={shown.views} />
            <div className="pair">
              <Text label="Likes (optional)" inputMode="numeric" max={16} value={form.likes} onChange={likes => set({ likes })} error={shown.likes} />
              <Text label="Comments (optional)" inputMode="numeric" max={16} value={form.comments} onChange={comments => set({ comments })} error={shown.comments} />
            </div>
            <Button type="submit" busy={busy}>Save results</Button>
          </>
        )}
      </Form>
    </Dialog>
  )
}

function Post({ r, editable }: { r: PostResult, editable: boolean }) {
  const t = useT()
  const { connections = [] } = useData()
  const { act } = useStore()
  const [busy, setBusy] = useState(false)
  const url = safeUrl(r.url)
  const linked = !!url && isYouTube(url) && connections.some(x => x.provider === 'youtube' && !x.practice)
  const go = async (task: () => ReturnType<typeof api.state>, done: string) => {
    setBusy(true)
    await act(task, done)
    setBusy(false)
  }
  return (
    <li>
      {url && <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="work-link">{host(url)}<span className="sr">, {url}</span></a>}
      {r.views === undefined
        ? <p className="note">These figures have expired. {editable ? 'Add them again when you like.' : 'They can add them again.'}</p>
        : (
          <dl>
            {([['Views', r.views], ['Likes', r.likes], ['Comments', r.comments]] as const).map(([label, n]) => n !== undefined && <div key={label}><dt>{t(label)}</dt><dd>{big(n)}</dd></div>)}
          </dl>
        )}
      {r.views !== undefined && <p className="hint">{r.checked ? 'Read from YouTube' : 'Entered by the creator'}, {day(r.savedAt)}</p>}
      {editable && (
        <div className="row">
          {linked && <Button look="line" className="small" busy={busy} onClick={() => go(() => api.checkResult(r.id), 'Read from YouTube')}>Read from YouTube</Button>}
          <Button look="quiet" className="small" disabled={busy} aria-label={`Remove ${r.url}`} onClick={() => go(() => api.removeResult(r.id), 'Removed')}>Remove</Button>
        </div>
      )}
    </li>
  )
}

export function Results({ c, isMaker }: { c: Collab, isMaker: boolean }) {
  const t = useT()
  const [adding, setAdding] = useState(false)
  const results = c.results ?? []
  const editable = isMaker && !c.blocked && (c.stage === 'submitted' || c.stage === 'completed')
  if (c.terms.mode === 'gift' || !(results.length || editable)) return null
  return (
    <section className="results" aria-labelledby="results-title">
      <div className="block-head"><h2 id="results-title">{t('Results')}</h2>{editable && <Button look="line" className="small" onClick={() => setAdding(true)}>Add a post</Button>}</div>
      {results.length ? <ul>{results.map(r => <Post key={r.id} r={r} editable={editable} />)}</ul> : <p className="hint">If this went out publicly, add how it did so you both have the numbers.</p>}
      {adding && <AddResult c={c} onClose={() => setAdding(false)} />}
    </section>
  )
}
