import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Contact } from '../components/consent.tsx'
import { Page } from '../components/layout.tsx'
import { checkScope } from '../components/trust.tsx'
import { linkScope, Outside } from '../components/social.tsx'
import { googleLinks } from '../lib/social.ts'
import { useData, useSite } from '../lib/store.tsx'

/** Both notices describe what the software does. The operator reviews them before a public launch. */
function Notice({ title, intro, children }: { title: string, intro: string, children: ReactNode }) {
  const site = useSite()
  return (
    <Page title={title} intro={intro} className="reading">
      {site ? (
        <section>
          <h2>Who runs this site</h2>
          <p>{site.operator} is the operator. Write to <Contact site={site} />.</p>
          <p>Version {site.policyVersion}{site.rehearsal && '. This is a rehearsal copy for the operator to review'}</p>
        </section>
      ) : <p className="note">This local copy has no operator. On a live site, their name, contact address and version appear here.</p>}
      {children}
    </Page>
  )
}

function useOperator() {
  const site = useSite()
  return { site, name: site?.operator ?? 'the operator', Name: site?.operator ?? 'The operator', hosted: !!site && site.payments !== 'off' }
}

export function Terms() {
  const { site, name, Name, hosted } = useOperator()
  const { social } = useData()
  return (
    <Notice title="Terms" intro="The rules for using Featfolk, in plain words.">
      <section>
        <h2>Who can join</h2>
        <p>You need to be 18 or older. Each account has one role, creator or brand, and one email you control. If you act for a brand, you need its permission.</p>
        <p>Keep your password and codes to yourself, and never send them to support. Tell support if you think someone else has got in.</p>
      </section>
      <section>
        <h2>What Featfolk does</h2>
        <p>Featfolk lets members show work, find each other and write down what they agree. {Name} runs the site. {Name} isn’t a party to your agreements, an agent or an employer.</p>
      </section>
      <section>
        <h2>Your agreements</h2>
        <p>An agreement is between the two members who accept it. Nothing is agreed until one accepts the exact terms the other wrote. You’re each responsible for doing what you accepted, and for your own invoices and tax.</p>
        <p>Before acceptance, either of you can walk away. After it, you can ask to cancel, and the project ends if the other person agrees.</p>
        <p>Sometimes a block or a limited account freezes work, so you can’t cancel it together. {Name} can close that project after reviewing a report. Closing it doesn’t move money or settle what you owe each other. Any rights you have by law still apply.</p>
      </section>
      <section>
        <h2>Money and perks</h2>
        <p>Featfolk doesn’t hold money and doesn’t guarantee that a payment, perk or piece of work will arrive.</p>
        {hosted && <p>For some fees in rupees, the payer can use a page run by Razorpay, a payment provider with its own terms. Refunds, disputes and timing depend on Razorpay and the banks.</p>}
        <p>
          {hosted
            ? 'You can also settle a fee directly, the way you agreed. If a hosted payment has already started, pay directly only if that payment shows as expired or cancelled. Paying while it’s open or processing could mean paying twice.'
            : 'Members settle fees directly, the way they agreed.'}
        </p>
      </section>
      <section>
        <h2>Checks and claims</h2>
        <p>“Name and link checked” means {name} looked at a member’s displayed name and saw that they control a public link on their profile. {checkScope} A confirmed email shows only that someone can open that mailbox.</p>
        <p>Be honest about who you are, what you made, who worked on it and how many people it reached. Don’t post fake reviews.</p>
      </section>
      {social && (
        <section>
          <h2>Linked social accounts</h2>
          <p>Link only an account you own or have permission to manage. A link shows that someone using a profile had access to that account on that date. {linkScope}</p>
          <p>Linking YouTube uses YouTube API Services. If you use it, you also agree to the <Outside href={googleLinks.terms}>YouTube Terms of Service</Outside>. Instagram’s own terms apply to your Instagram account.</p>
          <p>{social.practice ? 'On this copy, linked accounts are made up for practice.' : `${name} can remove a link that breaks these rules.`}</p>
        </section>
      )}
      <section>
        <h2>Work and rights</h2>
        <p>Upload only what you made or have permission to use, and get a yes from people who appear in it. You keep your rights. You let Featfolk store and show your public work so the site can run.</p>
        <p>What a partner may do with finished work is whatever your agreement says, and nothing more.</p>
      </section>
      <section>
        <h2>Labelling posts</h2>
        <p>If you post about something you were paid for, given or hosted for, say so clearly where people will see it. That can include gifts and trades. Check the advertising rules where you and your audience are.</p>
      </section>
      <section>
        <h2>Treating people well</h2>
        <p>No harassment, hate, threats, sexual content about minors, scams, spam, malware or illegal work. Don’t share someone’s private details, or ask anyone for passwords or codes.</p>
        <p>{Name} may review reports, limit an account or remove content to keep people safe or follow the law.</p>
      </section>
      <section>
        <h2>Complaints</h2>
        <p>
          Report a person or project from its menu. For anything else, <Link to="/support">contact support</Link>{site && <> or write to <Contact site={site} /></>}.
          You can ask for a decision to be looked at again. This doesn’t stop you going to a regulator or court.
        </p>
      </section>
      <section>
        <h2>Leaving and changes</h2>
        <p>You can close your account in settings once agreements and hosted payments have finished. Some records stay. The <Link to="/privacy">privacy notice</Link> says which.</p>
        <p>If these terms change, you’ll be asked to accept the new version before you carry on.</p>
      </section>
    </Notice>
  )
}

export function Privacy() {
  const { site, Name, name, hosted } = useOperator()
  const { social } = useData()
  return (
    <Notice title="Privacy notice" intro="What Featfolk keeps, who can see it and what you can ask for.">
      <section>
        <h2>What’s public</h2>
        <p>Once you publish, anyone can see your name, handle, photo, headline, location, bio, work, links, languages, offer preferences, starting fee, open briefs, reviews and the number of projects you’ve finished. If your name and link were checked, that shows too.{social && ' A linked social account shows only if you turn that on. People then see its name, platform and the date you checked it, plus an audience count if the platform gave one.'}</p>
        <p>Until you publish, your profile is private. You can hide it again at any time. Copies that other people or search engines made may stay out there.</p>
      </section>
      <section>
        <h2>What’s private</h2>
        <p>Your email, saved items, blocks, reports, support cases, check details and drafts aren’t shown to other members. Offers, terms, messages and shared work are visible to the two people in that project.</p>
        <p>Private doesn’t mean secret from {name}. A person working for the operator may read what’s needed to handle a report, a support case, a security problem or a legal request.</p>
      </section>
      <section>
        <h2>What’s stored, and why</h2>
        <dl>
          <div><dt>Account</dt><dd>Email, a scrambled form of your password, role, and when you confirmed your email and accepted each version of the terms. Used to let you in and keep others out.</dd></div>
          <div><dt>Profile and projects</dt><dd>What you type and upload, and the history of each agreement. Used to show your work and keep a shared record.</dd></div>
          <div><dt>Working together</dt><dd>Drafts, notes on them, results you add, and a brand’s own campaigns. Drafts, notes and results are seen only by the two people on the project. Campaigns are seen only by the brand. Dates from finished projects are used to show good habits on a profile.</dd></div>
          <div><dt>Safety and support</dt><dd>Reports, cases, answers and profile checks. Used to help and to keep people safe.</dd></div>
          <div><dt>Technical details</dt><dd>Limited request details, such as a network address, used to stop abuse and fix faults.</dd></div>
          {social && <div><dt>Linked accounts</dt><dd>For each one, the platform’s ID for it, its name and address, any audience count, how and when you checked it, and whether it’s shown. For YouTube, also an encrypted access token and private matching tags. Used to show the link you asked for, keep it current and stop two members linking the same account.</dd></div>}
          {hosted && <div><dt>Payments</dt><dd>Status, amount, reference and provider record numbers. Never your card or bank login details.</dd></div>}
        </dl>
      </section>
      {social && (
        <section>
          <h2>Instagram and YouTube</h2>
          {social.practice && <p>This copy uses made-up accounts, so nothing is sent to or read from Instagram or Google. On a live site, this is what happens.</p>}
          <dl>
            <div><dt>Instagram by message</dt><dd>You send us a code you asked for here. Instagram’s signed message tells us which account sent it. We look up that account’s username and follower count, and match it to the username you gave. We look it up again when you connect, and before a hidden link goes on your profile. If the username no longer matches, the link is deleted. We never need your password, or a security code from any other service.</dd></div>
            <div><dt>Instagram login</dt><dd>We read your account ID, username and follower count once, and don’t keep the access afterwards. We can’t post or message as you.</dd></div>
            <div>
              <dt>YouTube</dt>
              <dd>Linking YouTube uses YouTube API Services with read-only access. We read the IDs, names and public subscriber counts of the channels you manage. We can’t upload, edit or delete anything. The <Outside href={googleLinks.privacy}>Google Privacy Policy</Outside> explains how Google handles your data.</dd>
            </div>
            <div><dt>Checking YouTube</dt><dd>We keep an encrypted access token on the server. We use it to check your chosen channel when you confirm it, then once a day, and before a hidden link goes on your profile. If you no longer manage the channel, the link is deleted.</dd></div>
            <div><dt>Video figures</dt><dd>When you ask us to read a post’s results from YouTube, we check that the video is on your linked channel and read its view, like and comment counts. Only you and the person on that project see them. We delete them after 28 days, or when you disconnect the channel.</dd></div>
            <div><dt>Channels you don’t pick</dt><dd>We drop their names and counts after the check. We keep a private matching tag for each channel Google listed until our Google access is removed. It can’t be read back as a channel. It only stops two permissions from covering the same one.</dd></div>
            <div>
              <dt>Ending Google access</dt>
              <dd>If you cancel or disconnect, or a check runs out, we ask Google to end our access straight away. If Google isn’t answering, we keep trying for up to a day, then delete our token. You can also remove access yourself in your <Outside href={googleLinks.permissions}>Google account permissions</Outside>.</dd>
            </div>
            <div><dt>How long links last</dt><dd>An unfinished check runs out after ten minutes and is then deleted. A finished one lasts up to 28 days, then it’s deleted until you check again. If you change your Instagram username, disconnect the old link and do a fresh check.</dd></div>
            <div><dt>Hiding or removing</dt><dd>Hiding only takes an account off your public profile. Disconnecting deletes it from Featfolk. Neither changes the account itself. You can do both in <Link to="/settings">settings</Link>, and you don’t have to accept new terms first.</dd></div>
            <div><dt>Asking Instagram</dt><dd>In Instagram, open Settings, then Website permissions, then Apps and websites to remove Featfolk or ask for your login data to be deleted. For a deletion request, Instagram gets a link to a receipt that works for 7 days.</dd></div>
          </dl>
          <p>We use what Google provides only for this feature. We don’t sell it, use it for advertising or use it to train AI. That follows the <Outside href={googleLinks.data}>Google API Services User Data Policy</Outside>, including its Limited Use requirements.</p>
        </section>
      )}
      <section>
        <h2>Consent</h2>
        <p>You agree when you join, and again when the terms change. You can withdraw by closing your account. That doesn’t undo what happened before, and some records may have to stay.</p>
      </section>
      <section>
        <h2>Cookies</h2>
        <p>Featfolk sets a necessary cookie to keep you logged in.{site && ' If you joined before we confirmed emails, logging in with your old password sets a second necessary cookie for up to 15 minutes. It only lets you finish confirming your email in that browser, and it’s cleared once you do.'} It has no advertising or tracking cookies. Your browser also remembers how far you’ve scrolled in this tab.</p>
      </section>
      <section>
        <h2>Who else handles data</h2>
        <p>Service providers help run the site, for example to host it and to deliver codes and account emails. They get what they need for that job, and may handle it in another state or country.</p>
        {social && <p>If you link an account, Meta handles the Instagram login or message, and Google handles the YouTube sign-in, each under its own privacy policy.</p>}
        {hosted && <p>If you use hosted payment, Razorpay collects payment details on its own pages under its own privacy policy. A creator who links an account gives their business and bank details to Razorpay.</p>}
      </section>
      <section>
        <h2>Keeping it safe</h2>
        <p>Passwords are stored in a form that can’t be read back, access is limited, and traffic to a live site is encrypted. No system is perfectly safe. Use a password you don’t use anywhere else.</p>
      </section>
      <section>
        <h2>How long it stays</h2>
        <p>Your account data stays while your account is open. Closing it removes your login, public profile, uploads, briefs and saved items.</p>
        <p>Your partners keep their record of past agreements. Safety, payment and legally required records can stay for as long as they’re needed. Backups keep older copies for a limited time.</p>
        <p>Your old profile address is retired and never given to anyone else. To make sure of that, we keep a one-way scrambled form of it without your name, email or account. Someone who already knows the address could still match it.</p>
      </section>
      <section>
        <h2>What you can ask for</h2>
        <p>Correct your profile yourself at any time. Download your data or close your account in settings. To correct something else, ask for erasure, withdraw consent or complain, open a privacy case in <Link to="/support">support</Link>{site && <> or write to <Contact site={site} /></>}.</p>
        <p>{Name} may need to check that the account is yours. Never send support your password or any code, even if someone asks. Don’t send ID or bank details either. You can also complain to the data protection authority where you live.</p>
      </section>
    </Notice>
  )
}
