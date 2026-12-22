import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, SearchCheck } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import type { ProfileCheck as Check } from '../../../shared/contracts.ts'
import { host, moment, safeUrl } from '../lib/format.ts'
import { useData, useMe, useSite, useStore } from '../lib/store.tsx'
import { CopyText } from './account.tsx'
import { Button, Form, Select } from './ui.tsx'

/** What a check covers, and what it doesn’t. The same words everywhere. */
export const checkScope = 'It isn’t a check of government ID, an endorsement or a promise about payment.'

export function CheckedMark() {
  return <span className="checked"><SearchCheck aria-hidden />Name and link checked</span>
}
export function CheckedBadge() {
  const site = useSite()
  return (
    <details className="checked-more">
      <summary><CheckedMark /></summary>
      <p>{site?.operator ?? 'The operator'} checked this displayed name and control of a public link on this profile. {checkScope}</p>
    </details>
  )
}

const states: Record<Check['status'], string> = {
  pending: 'Waiting for review', approved: 'Name and link checked', declined: 'Not approved', revoked: 'No longer valid',
}

function Request({ links }: { links: string[] }) {
  const { run } = useStore()
  const [picked, setPicked] = useState(links[0])
  const url = links.includes(picked) ? picked : links[0]
  const submit = () => run(() => api.requestCheck(url)).then(r => r.ok ? null : r.message)
  return (
    <Form onSubmit={submit}>
      {busy => (
        <>
          <Select label="Link to check" value={url} options={links} onChange={setPicked} />
          <Button type="submit" look="line" busy={busy}>Request a check</Button>
        </>
      )}
    </Form>
  )
}

function Pending({ check }: { check: Check }) {
  const { act } = useStore()
  const url = safeUrl(check.url)
  return (
    <>
      {check.proof && (
        <ol className="proof-steps">
          <li>
            Copy this text exactly. Only you can see it here.
            <CopyText text={check.proof} label="Copy proof" />
          </li>
          <li>
            Put it somewhere anyone can see at {url ? <a href={url} target="_blank" rel="noopener noreferrer nofollow">{host(url)} <ArrowUpRight aria-hidden /></a> : check.url}, such as the bio or page text.
          </li>
          <li>Leave it there until the check is finished. A person looks at it, so it can take a while.</li>
        </ol>
      )}
      <Button look="line" onClick={() => act(api.cancelCheck, 'Request cancelled')}>Cancel request</Button>
    </>
  )
}

export function ProfileCheck() {
  const me = useMe()
  const { check, site } = useData()
  const links = me.links.filter(link => safeUrl(link))
  const settled = check?.status === 'pending' || check?.status === 'approved'
  return (
    <>
      <p>{site?.operator} can check that you control a public link on your profile, and that your displayed name fits it. {checkScope}</p>
      {check && (
        <div className="case" role="status">
          <p><b>{states[check.status]}</b></p>
          {check.status !== 'pending' && <p className="meta">{host(check.url)}{check.decidedAt && `, ${moment(check.decidedAt)}`}</p>}
          {check.note && <p>{check.note}</p>}
        </div>
      )}
      {check?.status === 'pending' && <Pending check={check} />}
      {settled && <p className="hint">Changing your name, removing that link or hiding your profile ends the check.</p>}
      {!settled && (!me.published
        ? <p><Link to="/workspace/profile">Publish your profile first</Link></p>
        : links.length ? <Request links={links} /> : <p><Link to="/workspace/profile">Add a link to your profile first</Link></p>)}
    </>
  )
}

export function Payouts() {
  const { site, payoutLinked } = useData()
  if (site?.payments === 'off') return <p>Hosted payment is off on this site, so the people you work with pay you directly, the way you agreed.</p>
  return (
    <>
      <p><b>{payoutLinked ? 'A payment account is linked.' : 'No payment account linked.'}</b></p>
      <p>
        {payoutLinked
          ? 'A payer can use Razorpay checkout for an approved project with a fee in rupees. The link says nothing about whether or when any payment will arrive.'
          : `To be paid through Razorpay you need a finished profile check. Then ask ${site?.operator} through support. You’ll set up the account with Razorpay itself.`}
        {site?.payments === 'test' && ' Payments here are in test mode, so no real money moves.'}
      </p>
      <p className="hint">Never put bank details, ID, passwords or codes in a support message.</p>
      <p><Link to="/support?topic=payment">Contact payment support</Link></p>
    </>
  )
}
