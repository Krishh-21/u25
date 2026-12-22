import { Link } from 'react-router-dom'
import { Contact } from '../components/consent.tsx'
import { Page, useTitle } from '../components/layout.tsx'
import { Empty } from '../components/ui.tsx'
import { modes } from '../../../shared/contracts.ts'
import { modeNames, modeNotes } from '../lib/format.ts'
import { checkScope } from '../components/trust.tsx'
import { countScope, linkScope } from '../components/social.tsx'
import { useData } from '../lib/store.tsx'

export function HowItWorks() {
  const { site, social } = useData()
  return (
    <Page title="How offers work" className="reading">
      <section>
        <h2>Five kinds of offer</h2>
        <dl>{modes.map(m => <div key={m}><dt>{modeNames[m]}</dt><dd>{modeNotes[m]}</dd></div>)}</dl>
      </section>
      <section>
        <h2>Agreeing</h2>
        <p>Every offer spells out who makes what, who provides what, the date, where the work can be used and whether a post is required. The other person can accept, decline or counter. A counter replaces the terms, and earlier versions stay in the history.</p>
        <p>Nothing is agreed until one person accepts the exact terms the other wrote. Messages open after that, and a message can’t change the terms.</p>
      </section>
      <section>
        <h2>Money and perks</h2>
        {site
          ? <p>Featfolk doesn’t hold or guarantee money. Members are responsible for their own invoices and tax. A payment shows as unconfirmed until the person who earned it says it arrived.</p>
          : <p>Featfolk doesn’t hold, move or guarantee money. Members pay each other directly and are responsible for their own invoices and tax. A payment shows as unconfirmed until the person who earned it says it arrived.</p>}
        {site && site.payments !== 'off' && <p>For some finished projects with a fee in rupees, the payer can use a page run by Razorpay instead of paying directly. Once that payment has started, pay directly only if it shows as expired or cancelled, so nobody pays twice. You’ll see what Razorpay says about that payment, separately from the maker’s own confirmation.</p>}
      </section>
      <section>
        <h2>Reviews and good habits</h2>
        <p>Once a project is finished, each of you can write a review. Neither of you can read the other’s until both are in. If only one is written, it opens after two weeks and reviews for that project close.</p>
        <p>A profile can also show habits from finished work here, such as delivering on time or paying promptly. These only ever say something good. If a profile has none, that means nothing: the person may be new here.</p>
      </section>
      <section>
        <h2>Using someone’s work</h2>
        <p>Approval of the work covers only the usage written in the terms. Ask again before running it as an ad, editing it or keeping it up for longer. Get a yes from everyone who appears in it.</p>
      </section>
      <section>
        <h2>Labelling posts in India</h2>
        <p>
          If you were paid, given a product or hosted, and you post about it, India’s consumer protection guidance and the advertising self-regulator’s code
          expect a clear label such as “Ad” that people can’t miss. That includes barter, and it can include gifts with no posting requirement. This is a reminder, not legal advice.
        </p>
      </section>
      {social && (
        <section>
          <h2>Linked social accounts</h2>
          <p>Creators and brands can link one Instagram account and one YouTube channel. Instagram works by sending a code in a message, if your account can send one, or by logging in with a creator or business account. YouTube works through Google. That links a channel and doesn’t log you in here. You confirm the account first, and it stays private unless you choose to show it.</p>
          <p>A link means someone using that profile had access to the account on that date. {linkScope} {countScope}</p>
          <p>{social.practice ? 'This copy uses made-up accounts, and marks them as practice. ' : ''}<Link to="/connect">Connect an account</Link></p>
        </section>
      )}
      <section>
        <h2>Stopping</h2>
        <p>Before anyone accepts, either person can walk away. {site ? 'After that, you can ask to cancel, and the project ends if the other person agrees.' : 'After that, cancelling takes both of you.'} Blocking ends contact at once and keeps the record readable for both.{site && ` If a block or a limited account leaves work stuck, report the project. ${site.operator} can close frozen work after reviewing a report.`}</p>
        {site && <p>“Name and link checked” means {site.operator} looked at a member’s displayed name and saw that they control a public link on their profile. {checkScope}</p>}
        <p>Featfolk doesn’t verify identities or audience numbers.{social && ' A linked social account shows only what the platform reported on the day of the check.'} A review here means two members finished a project together and one of them wrote about it.</p>
      </section>
    </Page>
  )
}

export function AccountClosed() {
  const { me, site } = useData()
  useTitle('Account closed')
  if (me) {
    return (
      <Empty level={1} title="You’re logged in">
        <p>This account is open.</p>
        <Link to="/workspace" className="btn solid">Go to your workspace</Link>
      </Empty>
    )
  }
  return (
    <Empty level={1} title="Your account is closed">
      <p>You’re logged out everywhere, and your public profile is gone. People you worked with keep their record of what you both agreed.</p>
      {site && <p>If you didn’t expect this, write to <Contact site={site} />.</p>}
      <Link to="/" className="btn solid">Go home</Link>
    </Empty>
  )
}

export function NotFound() {
  return (
    <Empty level={1} title="That page isn’t on the lineup">
      <p>The address may be old or mistyped.</p>
      <Link to="/" className="btn solid">Go home</Link>
    </Empty>
  )
}
