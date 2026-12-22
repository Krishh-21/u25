import { useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import type { Role } from '../../../shared/contracts.ts'
import { CodeGuard, CodeReveal } from '../components/account.tsx'
import { Contact } from '../components/consent.tsx'
import { CodeFields, codeProblem, EmailStep, NewPassword, useEmailCode } from '../components/email-code.tsx'
import { useTitle } from '../components/layout.tsx'
import { Button, Choice, Form, Text } from '../components/ui.tsx'
import { emailProblem, passwordProblem, recoveryCode, withNext } from '../lib/format.ts'
import { useData, useStore } from '../lib/store.tsx'

const art = { creator: '/media/isha.webp', brand: '/media/hills.webp' } as const

/** Trades a saved recovery code for a new password. */
function SavedCode({ role, onFresh }: { role: Role, onFresh: (code: string) => void }) {
  const { site } = useData()
  const { ask, refresh } = useStore()
  const [email, setEmail] = useState('')
  const [saved, setSaved] = useState('')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const code = recoveryCode(saved)
  const emailError = emailProblem(email)
  const submit = async () => {
    setTried(true)
    if (!code || emailError || passwordProblem(password, !!site)) return false as const
    const result = await ask(() => api.recover({ role, email: email.trim(), code, password }), true)
    if (!result.ok) return result.message
    // Every session for this account has just ended, including one in this browser. Someone else may also have signed in
    // meanwhile, so find out who is here before showing the code. The layout replaces this page for a new arrival.
    await refresh()
    onFresh(result.data.code)
    return null
  }
  return (
    <Form onSubmit={submit}>
      {busy => (
        <>
          <Text label="Email" type="email" value={email} onChange={setEmail} error={tried ? emailError : undefined} autoComplete="email" />
          <Text
            label="Recovery code" value={saved} onChange={setSaved} max={80} autoComplete="off" spellCheck={false} hint="Capitals, spaces and hyphens don’t matter"
            error={tried && !code ? 'Check the code. It’s eight groups of four, using 0 to 9 and A to F.' : undefined}
          />
          <NewPassword label="New password" value={password} onChange={setPassword} tried={tried} />
          <Button type="submit" look="accent" className="big" busy={busy}>Set new password</Button>
        </>
      )}
    </Form>
  )
}

/** Trades an emailed code for a new password. Also how an older account confirms its address. */
function EmailedCode({ role, onDone }: { role: Role, onDone: () => void }) {
  const { ask, refresh } = useStore()
  const c = useEmailCode(role, 'reset')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  if (c.stage !== 'code') return <EmailStep c={c} />
  const submit = async () => {
    setTried(true)
    const { code } = c
    if (!code || passwordProblem(password, true)) return false as const
    const result = await ask(() => api.resetEmail({ role, email: c.address, code, password }))
    if (!result.ok) return result.message
    await refresh()
    onDone()
    return null
  }
  return (
    <Form onSubmit={submit}>
      {busy => (
        <>
          <CodeFields c={c} error={tried ? codeProblem(c) : undefined} />
          <NewPassword label="New password" value={password} onChange={setPassword} tried={tried} />
          <Button type="submit" look="accent" className="big" busy={busy}>Set new password</Button>
        </>
      )}
    </Form>
  )
}

/** Signing in stays a separate step after either kind of reset. */
export function Recover({ role }: { role: Role }) {
  const { demoEnabled, site, me } = useData()
  const { act } = useStore()
  const [params] = useSearchParams()
  const [way, setWay] = useState<'email' | 'saved'>('email')
  const [fresh, setFresh] = useState('')
  const [done, setDone] = useState<'saved' | 'email' | null>(null)
  useTitle(`${role === 'creator' ? 'Creator' : 'Brand'} password reset`)
  const login = withNext(`/${role}/login`, params.get('next'))
  if (done) return <Navigate to={login} state={done === 'email' ? { reset: true } : null} replace />
  const who = me?.id ?? 'guest'
  const byEmail = site && way === 'email'
  // A released site only takes either kind of code from a guest. A local copy lets a member reset without logging out.
  const leaveFirst = site && me
  return (
    <div className={`entry ${role}`}>
      <div className="entry-art" aria-hidden><img src={art[role]} alt="" /></div>
      <div className="entry-main">
        {fresh
          ? (
            <>
              <h1>Password changed</h1>
              <p>You’re logged out everywhere. Your old code is used up, so here’s a new one.</p>
              <CodeReveal code={fresh} done="I’ve saved it, log in" onDone={() => setDone('saved')} />
            </>
          )
          : (
            <>
              <h1>Reset your {role} password</h1>
              {site
                ? (
                  <Choice
                    legend="How do you want to reset it?" value={way} onChange={setWay} look="pills"
                    options={[{ value: 'email', label: 'Send me a code' }, { value: 'saved', label: 'Use a saved code' }]}
                  />
                )
                : <p>Use the recovery code you saved from Settings. Featfolk doesn’t send reset emails, so without a code you can’t reset it here.</p>}
              {demoEnabled && !site && <p className="note">This is a local test copy that other people may share. Use practice details only, never a real password.</p>}
              {/* What was typed belongs to whoever was here at the time. */}
              {!byEmail && !leaveFirst && <SavedCode key={who} role={role} onFresh={setFresh} />}
              {byEmail && !leaveFirst && (
                <>
                  <p>Resetting also confirms that this email is yours. It logs you out everywhere and cancels any saved code.</p>
                  <EmailedCode role={role} onDone={() => setDone('email')} />
                  <p className="hint">
                    Joined before Featfolk confirmed emails? Log in with your old password first, then reset here in the same browser. If you’ve lost that password too, write to <Contact site={site} />. Don’t include a password or code.
                  </p>
                </>
              )}
              {leaveFirst && (
                <>
                  <p>You’re logged in as {me.name}. Log out first to reset a password.</p>
                  <Button onClick={() => act(api.logout)}>Log out and continue</Button>
                </>
              )}
              <p><Link to={login}>Back to login</Link></p>
            </>
          )}
      </div>
      <CodeGuard when={!!fresh} />
    </div>
  )
}
