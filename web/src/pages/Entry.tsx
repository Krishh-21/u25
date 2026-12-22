import { useState } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import type { Role } from '../../../shared/contracts.ts'
import { useTitle } from '../components/layout.tsx'
import { Face } from '../components/people.tsx'
import { VerifiedSignup } from '../components/signup.tsx'
import { Button, Form, Text } from '../components/ui.tsx'
import { profileProblems } from '../lib/discover.ts'
import { emailProblem, passwordProblem, place, safeNext, withNext } from '../lib/format.ts'
import { useData, useStore } from '../lib/store.tsx'

function useDestination() {
  const { me } = useData()
  const [params] = useSearchParams()
  const next = params.get('next')
  if (!me) return { next, leave: null }
  // Connecting an account doesn’t need a finished profile, so nobody is sent through setup on the way.
  const unfinished = !me.published && profileProblems(me).length > 0 && !/^\/connect(\?|$)/.test(next ?? '')
  return { next, leave: unfinished ? withNext('/onboarding', next && safeNext(next)) : safeNext(next) }
}

export function Doors({ login = false }: { login?: boolean }) {
  const { next, leave } = useDestination()
  useTitle(login ? 'Log in' : 'Join')
  if (leave) return <Navigate to={leave} replace />
  const page = login ? 'login' : 'signup'
  return (
    <div className="doors">
      <h1>{login ? 'Welcome back. Which side are you on?' : 'Which side are you on?'}</h1>
      <div className="doors-strip">
        <Link to={withNext(`/creator/${page}`, next)} className="door creator">
          <img src="/media/kai.webp" alt="" /><span>I’m a creator</span><small>Show work, pitch, collaborate</small>
        </Link>
        <Link to={withNext(`/brand/${page}`, next)} className="door brand">
          <img src="/media/tote.webp" alt="" /><span>I’m a brand</span><small>Find people, post briefs</small>
        </Link>
      </div>
      <p>
        {login ? 'New here?' : 'Already a member?'}{' '}
        <Link to={withNext(login ? '/join' : '/login', next)}>{login ? 'Create an account' : 'Log in to your account'}</Link>
      </p>
    </div>
  )
}

const art = {
  creator: { login: '/media/dev.webp', signup: '/media/tara.webp' },
  brand: { login: '/media/citrus.webp', signup: '/media/skin.webp' },
} as const

export function Entry({ role, login = false }: { role: Role, login?: boolean }) {
  const { next, leave } = useDestination()
  const { profiles, demoEnabled, demoOptions, site, social } = useData()
  const { state } = useLocation()
  const { run, act } = useStore()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const [entering, setEntering] = useState('')
  const [unconfirmed, setUnconfirmed] = useState('')
  const creator = role === 'creator'
  const title = login ? `${creator ? 'Creator' : 'Brand'} login` : creator ? 'Put your name on it' : 'Bring your brand'
  useTitle(login ? title : `${creator ? 'Creator' : 'Brand'} signup`)
  if (leave) return <Navigate to={leave} replace />

  const errors = {
    name: !login && name.trim().length < 2 ? 'Add a name with at least 2 characters.' : undefined,
    email: emailProblem(email),
    password: login
      ? password ? undefined : 'Add your password.'
      : passwordProblem(password, false),
  }
  const shown = tried ? errors : { name: undefined, email: undefined, password: undefined }
  const submit = () => {
    setTried(true)
    setUnconfirmed('')
    if (Object.values(errors).some(Boolean)) return false as const
    const input = { role, email: email.trim(), password }
    return run(() => login ? api.login(input) : api.register({ ...input, name: name.trim() }))
      .then(r => {
        if (r.ok) return null
        if (r.code !== 'EMAIL_REQUIRED') return r.message
        setUnconfirmed(r.message)
        return null
      })
  }
  const demo = demoEnabled && !site
  const samples = demo ? (demoOptions ?? profiles).filter(p => p.demo && p.role === role) : []
  const other = creator ? 'brand' : 'creator'
  const page = login ? 'login' : 'signup'
  return (
    <div className={`entry ${role}`}>
      <div className="entry-art" aria-hidden><img src={art[role][page]} alt="" /></div>
      <div className="entry-main">
        <h1>{title}</h1>
        {demo && (
          <p className="note">
            {social && !social.practice
              ? 'This copy runs on this computer. Create your own account to connect a real channel, with a password you don’t use anywhere else. The sample people below are shared and only practise.'
              : 'This is a local test copy that other people may share. Use practice details only, never a real password or anything private.'}
          </p>
        )}
        {login && state?.reset === true && <p className="note" role="status">Password changed. You’re logged out everywhere, so log in with the new one.</p>}
        {unconfirmed && (
          <div className="note stack">
            <p role="alert">{unconfirmed}</p>
            <p>Finish this in this browser within 15 minutes, before you log in again. We’ll email you a code, and you’ll choose a new password.</p>
            <Link to={withNext(`/${role}/recover`, next)} className="btn solid">Confirm by email</Link>
          </div>
        )}
        {!login && site
          ? <VerifiedSignup role={role} site={site} />
          : (
            <Form onSubmit={submit}>
              {busy => (
                <>
                  {!login && (
                    <Text
                      label={creator ? 'Your name' : 'Brand name'} value={name} onChange={setName} max={60} error={shown.name}
                      autoComplete={creator ? 'name' : 'organization'}
                    />
                  )}
                  <Text label="Email" type="email" value={email} onChange={setEmail} error={shown.email} autoComplete="email" />
                  <Text
                    label="Password" type="password" value={password} onChange={setPassword} max={128} error={shown.password}
                    hint={login ? undefined : 'At least 10 characters'} autoComplete={login ? 'current-password' : 'new-password'}
                  />
                  <Button type="submit" look="accent" className="big" busy={busy}>{login ? 'Log in' : 'Create account'}</Button>
                </>
              )}
            </Form>
          )}
        <p>
          {login && <><Link to={withNext(`/${role}/recover`, next)}>Forgot password?</Link><br /></>}
          {login ? 'New here? ' : 'Already a member? '}
          <Link to={withNext(`/${role}/${login ? 'signup' : 'login'}`, next)} title={`${creator ? 'Creator' : 'Brand'} ${login ? 'signup' : 'login'}`}>
            {login ? `Join as a ${role}` : 'Log in'}
          </Link>
          <br />
          <Link to={withNext(`/${other}/${page}`, next)}>I’m a {other} instead</Link>
        </p>
        {site && <p className="fine">Run by {site.operator}. <Link to="/terms">Terms</Link>, <Link to="/privacy">privacy</Link> and <Link to="/support">support</Link>.</p>}
        {samples.length > 0 && (
          <section className="samples" aria-labelledby="samples-title">
            <h2 id="samples-title">Or look around as someone else</h2>
            <p>These profiles are fictional. Everyone testing this copy shares them and can read their conversations.</p>
            <ul>
              {samples.map(p => (
                <li key={p.id}>
                  <button
                    type="button" disabled={!!entering} aria-busy={entering === p.id || undefined}
                    onClick={async () => {
                      setEntering(p.id)
                      await act(() => api.demo(p.id))
                      setEntering('')
                    }}
                  >
                    <Face p={p} /><span><b>{p.name}</b><small>{[p.categories[0], place(p)].filter(Boolean).join(', ')}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  )
}
