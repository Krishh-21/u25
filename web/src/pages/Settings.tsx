import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import { DownloadData, RecoveryCode } from '../components/account.tsx'
import { CloseAccount } from '../components/closing.tsx'
import { NewPassword } from '../components/email-code.tsx'
import { Page, useLogout } from '../components/layout.tsx'
import { Connections, countScope, linkScope } from '../components/social.tsx'
import { Payouts, ProfileCheck } from '../components/trust.tsx'
import { Button, Choice, Form, Switch, Text } from '../components/ui.tsx'
import { profileProblems } from '../lib/discover.ts'
import { passwordProblem } from '../lib/format.ts'
import { useLanguage } from '../lib/language.tsx'
import { canConnect } from '../lib/social.ts'
import { useData, useMe, useSite, useStore } from '../lib/store.tsx'

function Password() {
  const { run } = useStore()
  const released = !!useSite()
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  const currentError = current ? undefined : 'Add your current password.'
  const passwordError = passwordProblem(password, released)
  const submit = async () => {
    setTried(true)
    if (currentError || passwordError) return false as const
    const result = await run(() => api.password(current, password), 'Password changed')
    if (!result.ok) return result.message
    setCurrent('')
    setPassword('')
    setTried(false)
    return null
  }
  return (
    <Form onSubmit={submit}>
      {busy => (
        <>
          <Text label="Current password" type="password" autoComplete="current-password" max={128} value={current} onChange={setCurrent} error={tried ? currentError : undefined} />
          <NewPassword label="New password" value={password} onChange={setPassword} tried={tried} />
          <Button type="submit" busy={busy}>Change password</Button>
        </>
      )}
    </Form>
  )
}

export default function Settings() {
  const me = useMe()
  const { email, blocked, profiles, site, emailVerified, check, cases = [], social, connections = [] } = useData()
  const { act } = useStore()
  const logout = useLogout()
  const { t, language, choose } = useLanguage()
  const missing = profileProblems(me)
  const checking = check?.status === 'pending' || check?.status === 'approved'
  const waiting = cases.filter(c => !c.resolvedAt).length
  const stuck = !me.published && missing.length > 0
  return (
    <Page title="Settings" className="editor">
      <section>
        <h2>Visibility</h2>
        <div>
          <Switch
            label="Listed publicly" note={stuck ? `Add ${missing.join(', ')} first.` : `Anyone can find and open your profile.${checking ? ' Hiding it ends your profile check.' : ''}`}
            checked={me.published} disabled={stuck} onChange={published => void act(() => api.edit({ published }))}
          />
          <Switch
            label="Taking direct requests" note="Turn this off for a break. Your profile stays up."
            checked={me.available} onChange={available => void act(() => api.edit({ available }))}
          />
          <p><Link to="/workspace/profile">Edit profile</Link></p>
        </div>
      </section>
      <section>
        <h2>{t('Language')}</h2>
        <div>
          <Choice legend="Language" hideLegend look="pills" value={language} onChange={choose} options={[{ value: 'en', label: 'English' }, { value: 'hi', label: 'हिन्दी' }]} />
          <p className="hint">Hindi covers the menu, offers and project steps. The rest is still in English. {t('Your messages, names and prices are never translated.')}</p>
        </div>
      </section>
      {(social || connections.length > 0) && (
        <section>
          <h2>Social accounts</h2>
          <div>
            <Connections />
            {connections.length > 0 && <p>Hiding only takes an account off your public profile. Disconnecting deletes it from Featfolk.</p>}
            <p className="hint">{linkScope} {countScope}</p>
            {canConnect(social, connections) && <p><Link to="/connect">Connect an account</Link></p>}
          </div>
        </section>
      )}
      <section>
        <h2>Account</h2>
        <div>
          {me.demo
            ? <p className="note">You’re using a fictional sample account. Sample accounts share one login, so there’s no password to change.</p>
            : (
              <>
                <div>
                  <p>{email}</p>
                  {site && (
                    <p className="hint">
                      {emailVerified
                        ? 'Email confirmed. This shows only that you can open this mailbox.'
                        : 'Email not confirmed. Log out, then log in again to confirm it by email.'}
                    </p>
                  )}
                </div>
                <Password />
              </>
            )}
          <Button look="line" onClick={logout}>Log out</Button>
        </div>
      </section>
      {site && !me.demo && (
        <>
          <section>
            <h2>Profile check</h2>
            <div><ProfileCheck /></div>
          </section>
          {me.role === 'creator' && (
            <section>
              <h2>Payouts</h2>
              <div><Payouts /></div>
            </section>
          )}
          <section>
            <h2>Support</h2>
            <div>
              <p>{waiting ? `You have ${waiting} open ${waiting === 1 ? 'case' : 'cases'}.` : 'Ask about your account, privacy, safety or a payment.'}</p>
              <p><Link to="/support">Support and your cases</Link></p>
            </div>
          </section>
        </>
      )}
      {!me.demo && (
        <>
          <section>
            <h2>Recovery code</h2>
            <div><RecoveryCode /></div>
          </section>
          <section>
            <h2>Your data</h2>
            <div><DownloadData /></div>
          </section>
        </>
      )}
      <section>
        <h2>Blocked</h2>
        <div>
          {!blocked.length && <p className="note">You haven’t blocked anyone.</p>}
          <ul className="plain">
            {blocked.map(id => {
              const name = profiles.find(p => p.id === id)?.name ?? 'A member'
              return (
                <li key={id} className="row">
                  <span>{name}</span>
                  <Button look="line" className="small" aria-label={`Unblock ${name}`} onClick={() => act(() => api.block(id, false), 'Unblocked')}>Unblock</Button>
                </li>
              )
            })}
          </ul>
        </div>
      </section>
      {site && !me.demo && (
        <section>
          <h2>Close account</h2>
          <div><CloseAccount /></div>
        </section>
      )}
    </Page>
  )
}
