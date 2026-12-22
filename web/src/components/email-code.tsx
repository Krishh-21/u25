import { useEffect, useRef, useState } from 'react'
import { api } from '../../../shared/api.ts'
import type { EmailRequest, Role } from '../../../shared/contracts.ts'
import { emailProblem, passwordProblem } from '../lib/format.ts'
import { useSite, useStore } from '../lib/store.tsx'
import { Contact } from './consent.tsx'
import { Button, Check, Form, Text } from './ui.tsx'

const WAIT_MS = 60_000
const LIFE_MS = 600_000

/** One emailed code for one address and role. Lives in this page’s memory only, so a new address or role starts again. */
export function useEmailCode(role: Role, purpose: EmailRequest['purpose']) {
  const { ask } = useStore()
  const [email, setEmail] = useState('')
  /** `at` is 0 for a code that was sent before this page loaded. */
  const [sent, setSent] = useState<{ email: string, at: number, again: boolean } | null>(null)
  const [stage, setStage] = useState<'email' | 'code' | 'back'>('email')
  const [typed, setTyped] = useState('')
  const address = email.trim()
  const request = async (again: boolean) => {
    const result = await ask(() => api.emailCode({ role, email: address, purpose }))
    if (!result.ok) return result.message
    setSent({ email: address, at: Date.now(), again })
    setTyped('')
    setStage('code')
    return null
  }
  const plain = typed.replace(/[\s\p{Pd}]/gu, '')
  return {
    role, email, setEmail, address, sent, stage, typed, setTyped,
    code: /^\d{8}$/.test(plain) ? plain : null,
    begin: async (have: boolean) => {
      const recent = sent?.email === address && Date.now() - sent.at < WAIT_MS
      if (!have && !recent) return request(false)
      if (!recent) setSent({ email: address, at: 0, again: false })
      setStage('code')
      return null
    },
    resend: () => request(true),
    change: () => {
      setTyped('')
      setStage('back')
    },
  }
}
type EmailCode = ReturnType<typeof useEmailCode>

/** The first step: where to send a code. */
export function EmailStep({ c }: { c: EmailCode }) {
  const [tried, setTried] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const problem = emailProblem(c.email)
  // Someone who came back to fix the address wants the field. On first load the page heading comes first.
  const returned = c.stage === 'back'
  useEffect(() => { if (returned) box.current?.querySelector('input')?.focus() }, [returned])
  return (
    <Form
      onSubmit={pressed => {
        setTried(true)
        return problem ? false : c.begin(pressed === 'have')
      }}
    >
      {busy => (
        <>
          <div ref={box}>
            <Text
              label="Email" type="email" value={c.email} onChange={c.setEmail} error={tried ? problem : undefined} autoComplete="email"
              hint="We’ll send an eight-digit code to check it’s yours."
            />
          </div>
          <div className="row">
            <Button type="submit" look="accent" className="big" busy={busy}>Email me a code</Button>
            <Button type="submit" look="quiet" value="have" disabled={busy}>I already have a code</Button>
          </div>
        </>
      )}
    </Form>
  )
}

function useNow(from: number) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!from) return
    const tick = () => {
      setNow(Date.now())
      if (Date.now() - from > LIFE_MS) clearInterval(timer)
    }
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [from])
  return Math.max(now, from)
}

/** The code itself, with a way to get another or fix the address. Belongs inside the form that uses it. */
export function CodeFields({ c, error }: { c: EmailCode, error?: string }) {
  const site = useSite()
  const box = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const at = c.sent?.at ?? 0
  const now = useNow(at)
  const wait = at ? Math.ceil((at + WAIT_MS - now) / 1000) : 0
  const old = at > 0 && now - at > LIFE_MS
  // Focus reads out the label and hint, so this also announces a fresh code.
  useEffect(() => { box.current?.querySelector('input')?.focus() }, [at])
  const again = async () => {
    setBusy(true)
    setProblem('')
    const failed = await c.resend()
    setBusy(false)
    if (failed) setProblem(failed)
  }
  const sentence = !at
    ? `Use the latest code we emailed to ${c.address}.`
    : `If ${c.address} can be used here, ${c.sent?.again ? 'a new' : 'a'} code is on its way. It works for ten minutes. Check your spam folder too.`
  return (
    <div className="code-step" ref={box}>
      <Text
        label="Eight-digit code" inputMode="numeric" autoComplete="one-time-code" spellCheck={false} max={20} value={c.typed} onChange={c.setTyped}
        error={error} hint={sentence}
      />
      <p role="status" className="hint">{old && 'This code is more than ten minutes old, so it has stopped working. Send a new one.'}</p>
      <div className="row">
        <Button look="line" className="small" disabled={wait > 0} busy={busy} onClick={again}>Send a new code</Button>
        <Button look="quiet" className="small" onClick={c.change}>Use a different email</Button>
      </div>
      {wait > 0 && <p className="hint">You can ask for another in {wait === 1 ? '1 second' : `${wait} seconds`}.</p>}
      {problem && <p className="error" role="alert">{problem}</p>}
      <details className="code-help">
        <summary>Code not here yet?</summary>
        <p>Email can take a few minutes. Check your spam folder and the address above. If more than one code arrives, use the newest.</p>
        <p>You can ask once a minute, up to five times an hour for each email. After five, wait an hour before asking again.</p>
        <p>To protect people’s privacy, we can’t say here whether an email was sent or belongs to an account. Check that you chose the right one, creator or brand.</p>
        {site && <p>Still stuck? Write to <Contact site={site} />. Never send your password or a code.</p>}
      </details>
    </div>
  )
}
export const codeProblem = (c: EmailCode) => c.code ? undefined : 'Enter the eight digits from the email.'

/** A password being chosen, not one being checked. */
export function NewPassword({ label, value, onChange, tried }: { label: string, value: string, onChange: (value: string) => void, tried: boolean }) {
  const released = !!useSite()
  const [shown, setShown] = useState(false)
  return (
    <div className="new-password">
      <Text
        label={label} type={shown ? 'text' : 'password'} value={value} onChange={onChange} autoComplete="new-password" spellCheck={false}
        max={released ? undefined : 128} error={tried ? passwordProblem(value, released) : undefined}
        hint={released ? 'At least 15 characters. A few unrelated words work well.' : 'At least 10 characters'}
      />
      {released && <Check label="Show characters" checked={shown} onChange={setShown} />}
    </div>
  )
}
