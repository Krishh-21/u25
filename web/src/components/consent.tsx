import { useEffect, useRef, useState } from 'react'
import { api } from '../../../shared/api.ts'
import type { LaunchSite } from '../../../shared/contracts.ts'
import { useMe, useStore } from '../lib/store.tsx'
import { DownloadData } from './account.tsx'
import { CloseAccount } from './closing.tsx'
import { GateLinks } from './gate-links.tsx'
import { useLogout } from './layout.tsx'
import { Button, Check, Dialog, Form } from './ui.tsx'

/** Remembers which version was agreed to, so a newer one always needs a fresh yes. */
export function useConsent(site: LaunchSite) {
  const [adult, setAdult] = useState(false)
  const [version, setVersion] = useState('')
  const agreed = version === site.policyVersion
  return { site, adult, setAdult, agreed, agree: (on: boolean) => setVersion(on ? site.policyVersion : ''), ready: adult && agreed }
}

/** Opens beside the form, so nothing typed is lost. */
const Notice = ({ to, name }: { to: string, name: string }) => (
  <a href={to} target="_blank" rel="noopener noreferrer">Read the {name}<span className="sr"> (opens in a new tab)</span></a>
)

export function ConsentFields({ consent: c, tried }: { consent: ReturnType<typeof useConsent>, tried: boolean }) {
  return (
    <div className="consent">
      <Check label="I’m 18 or older" checked={c.adult} onChange={c.setAdult} error={tried && !c.adult ? 'You need to be 18 or older to use Featfolk.' : undefined} />
      <Check
        label="I accept the terms and have read the privacy notice" checked={c.agreed} onChange={c.agree}
        error={tried && !c.agreed ? 'You need to accept the terms to carry on.' : undefined}
        hint={<>Version {c.site.policyVersion}. <Notice to="/terms" name="terms" /> <Notice to="/privacy" name="privacy notice" /></>}
      />
    </div>
  )
}

export const Contact = ({ site }: { site: LaunchSite }) => <a href={`mailto:${site.supportEmail}`}>{site.supportEmail}</a>

/** Taking a profile down never depends on agreeing to anything. Answers here, because toasts sit under the dialog. */
function HideProfile() {
  const { run } = useStore()
  const { published } = useMe()
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [problem, setProblem] = useState('')
  const done = useRef<HTMLParagraphElement>(null)
  // The button is gone by then, so focus needs somewhere to land.
  useEffect(() => { if (hidden) done.current?.focus() }, [hidden])
  const hide = async () => {
    setBusy(true)
    setProblem('')
    const result = await run(() => api.edit({ published: false }))
    setBusy(false)
    if (result.ok) setHidden(true)
    else setProblem(result.message)
  }
  return (
    <>
      {published && (
        <>
          <p>Your profile is public. You can hide it without agreeing.</p>
          <Button look="line" busy={busy} onClick={hide}>Hide profile</Button>
        </>
      )}
      {problem && <p role="alert" className="error">{problem}</p>}
      <p role="status" tabIndex={-1} ref={done}>{hidden && !published && 'Your profile is hidden. Only you can see it now.'}</p>
    </>
  )
}

/** Sits over whatever the member was doing, so a draft underneath survives. The other ways out stay open. */
export function TermsGate({ site }: { site: LaunchSite }) {
  const { run } = useStore()
  const logout = useLogout()
  const consent = useConsent(site)
  const [tried, setTried] = useState(false)
  const submit = async () => {
    setTried(true)
    if (!consent.ready) return false as const
    const result = await run(() => api.acceptTerms(site.policyVersion), 'Thanks, you’re all set')
    return result.ok ? null : result.message
  }
  return (
    <Dialog title="Our terms have changed" onClose={() => {}} locked className="roomy">
      <p>{site.operator} published a new version. Read it, then agree to keep using your account. Your work is still here.</p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            <ConsentFields consent={consent} tried={tried} />
            <div className="row">
              <Button type="submit" look="accent" busy={busy}>Agree and continue</Button>
              <Button look="line" onClick={logout}>Log out</Button>
            </div>
          </>
        )}
      </Form>
      <section className="gate-more" aria-label="If you’d rather not agree">
        <h3>If you’d rather not agree</h3>
        <p>Questions go to <Contact site={site} />.</p>
        <HideProfile />
        <GateLinks />
        <DownloadData />
        <CloseAccount />
      </section>
    </Dialog>
  )
}
