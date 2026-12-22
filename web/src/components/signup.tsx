import { useState } from 'react'
import { api } from '../../../shared/api.ts'
import type { LaunchSite, Role } from '../../../shared/contracts.ts'
import { passwordProblem } from '../lib/format.ts'
import { useStore } from '../lib/store.tsx'
import { ConsentFields, useConsent } from './consent.tsx'
import { CodeFields, codeProblem, EmailStep, NewPassword, useEmailCode } from './email-code.tsx'
import { Button, Form, Text } from './ui.tsx'

/** Joining a released site: prove the mailbox first, then make the account. */
export function VerifiedSignup({ role, site }: { role: Role, site: LaunchSite }) {
  const { run } = useStore()
  const c = useEmailCode(role, 'signup')
  const consent = useConsent(site)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [tried, setTried] = useState(false)
  if (c.stage !== 'code') return <EmailStep c={c} />
  const creator = role === 'creator'
  const nameError = name.trim().length < 2 ? 'Add a name with at least 2 characters.' : undefined
  const submit = async () => {
    setTried(true)
    if (!c.code || nameError || passwordProblem(password, true) || !consent.ready) return false as const
    const input = { role, email: c.address, password, name: name.trim(), emailCode: c.code, adult: true, policyVersion: site.policyVersion }
    const result = await run(() => api.register(input))
    return result.ok ? null : result.message
  }
  return (
    <Form onSubmit={submit}>
      {busy => (
        <>
          <CodeFields c={c} error={tried ? codeProblem(c) : undefined} />
          <Text
            label={creator ? 'Your name' : 'Brand name'} value={name} onChange={setName} max={60} error={tried ? nameError : undefined}
            autoComplete={creator ? 'name' : 'organization'}
          />
          <NewPassword label="Password" value={password} onChange={setPassword} tried={tried} />
          <ConsentFields consent={consent} tried={tried} />
          <Button type="submit" look="accent" className="big" busy={busy}>Create account</Button>
        </>
      )}
    </Form>
  )
}
