import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../../../shared/api.ts'
import type { SocialConnection } from '../../../shared/contracts.ts'
import { providerNames } from '../lib/social.ts'
import { useData, useMe, useStore } from '../lib/store.tsx'
import type { Outcome } from '../lib/store.tsx'
import { AlsoRemove, noun, PlatformIcon, PracticeTag, whoSees } from './social.tsx'
import { Button, Form } from './ui.tsx'

type Done = { id: string, label: string, what: 'hidden' | 'gone' }

/** One account. Its question opens in place, because this already sits inside a dialog. */
function GateLink({ c, onDone }: { c: SocialConnection, onDone: (done: Done) => void }) {
  const { published } = useMe()
  const { run, refresh } = useStore()
  const id = useId()
  const row = useRef<HTMLLIElement>(null)
  const question = useRef<HTMLParagraphElement>(null)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => { if (asking) question.current?.focus() }, [asking])
  /** Buttons switch off while they wait, which can drop focus. */
  const focus = (selector: string) => setTimeout(() => row.current?.querySelector<HTMLElement>(selector)?.focus())
  const change = async (what: Done['what'], task: () => ReturnType<typeof api.showSocial>) => {
    setBusy(true)
    setProblem('')
    const result: Outcome = await run(task)
    // It ran out or went from another tab. There’s nothing left here to act on.
    const missing = !result.ok && result.status === 404
    if (missing) await refresh()
    setBusy(false)
    if (result.ok || missing) onDone({ id: c.id, label: c.label, what: missing ? 'gone' : what })
    return result.ok ? null : result.message
  }
  const hide = async () => {
    const failure = await change('hidden', () => api.showSocial(c.id, false))
    if (!failure) return
    setProblem(failure)
    focus('[data-hide]')
  }
  const leave = async () => {
    const failure = await change('gone', () => api.disconnectSocial(c.id))
    if (failure) focus('[type=submit]')
    return failure
  }
  const keep = () => {
    if (busy) return
    setAsking(false)
    focus('[aria-expanded]')
  }
  return (
    <li ref={row}>
      <PlatformIcon provider={c.provider} />
      <div>
        <p><b>{c.label}</b> {c.practice && <PracticeTag />}</p>
        <p className="meta">{providerNames[c.provider]}. {whoSees(c, published)}</p>
      </div>
      <div className="row">
        {c.visible && <Button look="line" className="small" data-hide="" aria-label={`Hide ${c.label} from my profile`} busy={busy && !asking} disabled={busy} onClick={hide}>Hide</Button>}
        <Button
          look="line" className="small" aria-label={`Disconnect ${c.label}`} aria-expanded={asking} aria-controls={asking ? id : undefined} disabled={busy}
          onClick={() => {
            setProblem('')
            setAsking(!asking)
          }}
        >
          Disconnect
        </Button>
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
      {asking && (
        <div
          id={id} className="gate-sure" role="group" aria-labelledby={id + 'q'}
          onKeyDown={e => {
            if (e.key !== 'Escape') return
            // Answers the question only. The dialog around it stays as it is.
            e.preventDefault()
            keep()
          }}
        >
          <p id={id + 'q'} tabIndex={-1} ref={question} className="gate-ask">Disconnect {c.label}?</p>
          <p>This deletes the link from Featfolk. Your {providerNames[c.provider]} {noun(c.provider)} isn’t changed.</p>
          <AlsoRemove c={c} />
          <Form onSubmit={leave}>
            {waiting => (
              <div className="row">
                <Button type="submit" className="danger small" busy={waiting}>Yes, disconnect</Button>
                <Button look="quiet" className="small" disabled={waiting} onClick={keep}>Keep it</Button>
              </div>
            )}
          </Form>
        </div>
      )}
    </li>
  )
}

/** Taking a link down never depends on agreeing to anything. Showing one, or checking it again, does. */
export function GateLinks() {
  const { connections = [] } = useData()
  const [done, setDone] = useState<Done | null>(null)
  const status = useRef<HTMLParagraphElement>(null)
  // Checked against the newest state, so it never outlives what it describes.
  const now = done && connections.find(c => c.id === done.id)
  const said = !done ? ''
    : done.what === 'gone' ? now ? '' : `${done.label} is disconnected.`
      : now && !now.visible ? `${done.label} is hidden. Only you can see it now.` : ''
  // The button is gone by then, so focus needs somewhere to land.
  useEffect(() => { if (said) status.current?.focus() }, [said])
  if (!connections.length && !done) return null
  return (
    <div className="gate-links" role="group" aria-label="Your linked accounts">
      {connections.length > 0 && (
        <>
          <p>You can hide or disconnect a linked account without agreeing. Hiding takes it off your public profile. Disconnecting deletes it from Featfolk.</p>
          <ul>{connections.map(c => <GateLink key={c.id} c={c} onDone={setDone} />)}</ul>
        </>
      )}
      <p role="status" tabIndex={-1} ref={status}>{said}</p>
    </div>
  )
}
