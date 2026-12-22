import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import { supportTopics } from '../../../shared/contracts.ts'
import type { LaunchSite, SupportCase, SupportTopic } from '../../../shared/contracts.ts'
import { Contact } from '../components/consent.tsx'
import { Page } from '../components/layout.tsx'
import { Button, Form, Select, Text, UnsavedGuard } from '../components/ui.tsx'
import { moment } from '../lib/format.ts'
import { useData, useStore } from '../lib/store.tsx'

const topicNames: Record<SupportTopic, string> = {
  privacy: 'Privacy and my data', safety: 'Safety', payment: 'Payments and payouts', account: 'My account',
}
const LEAST = 10

function CaseForm({ cases }: { cases: SupportCase[] }) {
  const { run } = useStore()
  const [params] = useSearchParams()
  const [topic, setTopic] = useState<SupportTopic>(() => supportTopics.find(t => t === params.get('topic')) ?? 'account')
  const [message, setMessage] = useState('')
  const [tried, setTried] = useState(false)
  const [opened, setOpened] = useState('')
  const short = message.trim().length < LEAST
  const submit = async () => {
    setTried(true)
    if (short) return false as const
    const known = new Set(cases.map(c => c.id))
    const result = await run(() => api.support(topic, message.trim()))
    if (!result.ok) return result.message
    setOpened(result.data.cases?.find(c => !known.has(c.id))?.id ?? '')
    setMessage('')
    setTried(false)
    return null
  }
  return (
    <>
      <UnsavedGuard when={!!message.trim()} title="Leave without sending?" body="Your message hasn’t been sent." />
      <Form onSubmit={submit}>
        {busy => (
          <>
            <Select label="Topic" value={topic} options={supportTopics.map(t => [t, topicNames[t]] as [string, string])} onChange={t => setTopic(t as SupportTopic)} />
            <Text
              label="What do you need?" rows={6} max={2000} value={message} onChange={setMessage} error={tried && short ? `Add a little more, at least ${LEAST} characters.` : undefined}
              hint="Never include passwords, codes, bank details or ID. For a payment, add the reference from the project."
            />
            <Button type="submit" busy={busy}>Send to support</Button>
          </>
        )}
      </Form>
      <p role="status" className={opened ? 'note' : undefined}>{opened && `Case ${opened} is open. The answer will appear on this page.`}</p>
    </>
  )
}

function Cases({ cases }: { cases: SupportCase[] }) {
  if (!cases.length) return <p className="note">You have no cases yet.</p>
  return (
    <ul className="cases" aria-label="Your cases">
      {cases.map(c => (
        <li key={c.id} className="case">
          <p className="case-top"><b>{topicNames[c.topic]}</b><span className={c.resolvedAt ? 'state' : 'state open'}>{c.resolvedAt ? 'Resolved' : c.answer ? 'Answered' : 'Open'}</span></p>
          <p className="meta">{c.id}, sent {moment(c.createdAt)}</p>
          <p className="said">{c.message}</p>
          {c.answer && (
            <blockquote>
              <p className="meta">Answer{c.resolvedAt && `, ${moment(c.resolvedAt)}`}</p>
              <p className="said">{c.answer}</p>
            </blockquote>
          )}
        </li>
      ))}
    </ul>
  )
}

const About = ({ site }: { site: LaunchSite }) => (
  <section>
    <h2>Who answers</h2>
    <p>{site.operator} runs this site and answers questions about accounts, privacy, safety and payments. You can also write to <Contact site={site} />. Never send a password or code, even if someone asks for it.</p>
    <p>This isn’t an emergency service. If someone is in danger, contact your local emergency number first.</p>
  </section>
)

export default function Support() {
  const { site, me, cases = [] } = useData()
  if (!site) {
    return (
      <Page title="Support" className="reading">
        <p className="note">This local copy has no operator, so there’s nobody to contact here.</p>
      </Page>
    )
  }
  if (!me || me.demo) {
    return (
      <Page title="Support" className="reading">
        <About site={site} />
        {!me && (
          <section>
            <h2>Already a member?</h2>
            <p>Open a case from your account and we’ll keep the answer there.</p>
            <p><Link to="/login?next=%2Fsupport" className="btn line">Log in to open a case</Link></p>
          </section>
        )}
      </Page>
    )
  }
  return (
    <Page title="Support" className="editor">
      <section>
        <h2>Open a case</h2>
        <div><CaseForm cases={cases} /></div>
      </section>
      <section>
        <h2>Your cases</h2>
        <div><Cases cases={cases} /></div>
      </section>
      <section>
        <h2>Who answers</h2>
        <div>
          <p>{site.operator} runs this site. You can also write to <Contact site={site} />. Never send a password or code, even if someone asks for it.</p>
          <p>This isn’t an emergency service. If someone is in danger, contact your local emergency number first.</p>
        </div>
      </section>
    </Page>
  )
}
