import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import { holdsAccount } from '../lib/checkout.ts'
import { useData, useStore } from '../lib/store.tsx'
import { useDownload } from './account.tsx'
import { Button, Check, Dialog, Form, Text } from './ui.tsx'

function CloseDialog({ onClose }: { onClose: () => void }) {
  const { run } = useStore()
  const navigate = useNavigate()
  const download = useDownload()
  const [current, setCurrent] = useState('')
  const [sure, setSure] = useState(false)
  const [tried, setTried] = useState<'copy' | 'close' | null>(null)
  const [note, setNote] = useState('')
  const submit = async (pressed?: string) => {
    const copy = pressed === 'copy'
    setTried(copy ? 'copy' : 'close')
    setNote('')
    if (!current || (!copy && !sure)) return false as const
    if (copy) {
      const problem = await download(current)
      if (problem === null) setNote('Your download has started.')
      return problem
    }
    const goodbye = '/account-closed'
    const result = await run(() => api.closeAccount(current), undefined, goodbye)
    if (!result.ok) return result.message
    // This can also start on a public page, which would otherwise stay where it is.
    await navigate(goodbye, { replace: true })
    return null
  }
  return (
    <Dialog title="Close your account?" onClose={onClose}>
      <p>This can’t be undone. It logs you out everywhere and removes your login, public profile, uploads, briefs and pending offers.</p>
      <p>
        Your old profile address is retired, so nobody else can take it. People you’ve worked with keep their record of what you both agreed. Safety, payment and legally required records can stay too, and backups last for a limited time.
      </p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            <Text
              label="Your current password" type="password" autoComplete="current-password" max={128} value={current} onChange={setCurrent}
              error={tried && !current ? 'Add your current password.' : undefined}
            />
            {/* First in the form, so pressing Enter in the password field does the safe thing. */}
            <Button type="submit" look="line" value="copy" busy={busy && tried === 'copy'} disabled={busy}>Download a copy first</Button>
            <p role="status" className="hint">{note}</p>
            <Check
              label="I understand that closing is permanent" checked={sure} onChange={setSure}
              error={tried === 'close' && !sure ? 'Tick this to confirm.' : undefined}
            />
            <div className="row">
              <Button type="submit" className="danger" busy={busy && tried === 'close'} disabled={busy}>Close account permanently</Button>
              <Button look="quiet" disabled={busy} onClick={onClose}>Keep my account</Button>
            </div>
          </>
        )}
      </Form>
    </Dialog>
  )
}

export function CloseAccount() {
  const { collabs } = useData()
  const holding = collabs.filter(holdsAccount)
  if (holding.length) {
    return (
      <>
        <p>These need to finish before you can close your account. Agreements end when the work is approved or you both cancel. If contact is blocked, open the project to report it, and support can close it after a review. Payments end when the provider finishes with them, or support confirms a final outcome.</p>
        <ul className="plain" aria-label="Unfinished">
          {holding.map(c => (
            <li key={c.id} className="row">
              <Link to={`/inbox/${c.id}`}>{c.title}</Link>
              <span className="meta">{c.stage === 'completed' ? 'Payment not finished' : 'Agreement in progress'}</span>
            </li>
          ))}
        </ul>
      </>
    )
  }
  return <CloseButton />
}

/** Holds its own state, so losing permission closes the dialog for good. */
function CloseButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <p>Remove your login and public profile for good. You can download a copy of your data first.</p>
      <Button look="line" onClick={() => setOpen(true)}>Close account</Button>
      {open && <CloseDialog onClose={() => setOpen(false)} />}
    </>
  )
}
