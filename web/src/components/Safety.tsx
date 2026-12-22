import { useEffect, useRef, useState } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import type { Profile } from '../../../shared/contracts.ts'
import { useData, useSite, useStore } from '../lib/store.tsx'
import { CopyText } from './account.tsx'
import { Button, Dialog, Form, Menu, Text, UnsavedGuard } from './ui.tsx'

/** Shown once. The reference isn’t kept anywhere on this device. */
function ReportSent({ reference, name, onClose }: { reference: string, name: string, onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus() }, [])
  return (
    <Dialog title="Report sent" onClose={onClose}>
      <p>Keep this reference. You’ll need it if you contact support about this report. {name} hasn’t been told.</p>
      <div role="group" aria-label="Report reference" tabIndex={-1} ref={box} className="reference"><CopyText text={reference} label="Copy reference" /></div>
      <Button onClick={onClose}>Done</Button>
    </Dialog>
  )
}

/** `inline` is a plain report button, for the moments when reporting is the way forward. */
export function Safety({ p, collabId, inline }: { p: Profile, collabId?: string, inline?: boolean }) {
  const { blocked } = useData()
  const site = useSite()
  const { run, act } = useStore()
  const [open, setOpen] = useState<'report' | 'block' | null>(null)
  const [reason, setReason] = useState('')
  const [tried, setTried] = useState(false)
  const [reference, setReference] = useState('')
  const isBlocked = blocked.includes(p.id)
  const close = () => setOpen(null)
  const report = () => {
    setTried(true)
    if (reason.trim().length < 5) return false as const
    return run(() => api.report(p.id, reason.trim(), collabId), 'Report saved').then(result => {
      if (!result.ok) return result.message
      setReason('')
      setTried(false)
      close()
      if (site) setReference(result.data.reportReference ?? '')
      return null
    })
  }
  return (
    <>
      <UnsavedGuard when={!!reason.trim()} title="Leave without sending?" body="Your report hasn’t been sent." stay="Keep writing" />
      {inline ? <Button look="line" onClick={() => setOpen('report')}>Report this project</Button> : (
        <Menu label="More options" className="icon-btn" trigger={<MoreHorizontal aria-hidden />}>
          <button type="button" onClick={() => setOpen('report')}>Report</button>
          {isBlocked
            ? <button type="button" onClick={() => act(() => api.block(p.id, false), 'Unblocked')}>Unblock</button>
            : <button type="button" onClick={() => setOpen('block')}>Block</button>}
        </Menu>
      )}
      {open === 'report' && (
        <Dialog title={`Report ${p.name}`} onClose={close}>
          <p>
            {site
              ? `Your report goes to ${site.operator} and isn’t shown to ${p.name}. They may read this project to look into it. Block ${p.name} if you want contact to stop now. If anyone is in danger, contact your local emergency number first.`
              : `Your report is saved privately and isn’t shown to ${p.name}. This pilot has no review team yet, so block them if you want contact to stop now.`}
          </p>
          <Form onSubmit={report}>
            {busy => (
              <>
                <Text
                  label="What happened?" rows={5} max={1000} value={reason} onChange={setReason}
                  error={tried && reason.trim().length < 5 ? 'Add a little more, at least 5 characters.' : undefined}
                />
                <Button type="submit" busy={busy}>Send report</Button>
              </>
            )}
          </Form>
        </Dialog>
      )}
      {reference && <ReportSent reference={reference} name={p.name} onClose={() => setReference('')} />}
      {open === 'block' && (
        <Dialog title="Stop contact?" onClose={close}>
          <p>Neither of you can send new offers or messages, and shared projects become read-only. The history stays with you both. You can undo this in settings.</p>
          <div className="row">
            <Button onClick={async () => { if (await act(() => api.block(p.id, true))) close() }}>Block {p.name}</Button>
            <Button look="line" onClick={close}>Keep contact</Button>
          </div>
        </Dialog>
      )}
    </>
  )
}
