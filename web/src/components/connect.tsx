import { createContext, use, useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, Eye, Hash, KeyRound, ListX, PencilOff, RefreshCw, Send, Timer, Unplug, Users } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import type { SocialConnection, SocialDm, SocialIdentity, SocialPending, SocialProvider, SocialReview } from '../../../shared/contracts.ts'
import googleG from '../assets/google-g.png'
import { leaveFor } from '../lib/checkout.ts'
import { first, withNext } from '../lib/format.ts'
import { accountUrl, audience, authorizeUrl, explain, googleLinks, inboxUrl, instagramName, offers, providerNames, providerOf, providers, stepFor, stepPath } from '../lib/social.ts'
import type { Result, Step } from '../lib/social.ts'
import { useData, useMe, useStore } from '../lib/store.tsx'
import { CopyText } from './account.tsx'
import { useTitle } from './layout.tsx'
import { Face, nameOf } from './people.tsx'
import { Connections, countScope, linkScope, noun, Outside, PlatformIcon, PracticeTag } from './social.tsx'
import { Button, Check, Dialog, Form, Switch, Text } from './ui.tsx'

type Flow = {
  go: (to: Step, replace?: boolean) => void
  put: (pending: SocialPending | null) => void
  /** The service says this check is over. */
  lapse: (pending: SocialPending) => void
  cancel: (pending: SocialPending) => Promise<string | null>
  /** Set when we couldn’t find out about an unfinished check. */
  retry: (() => void) | null
}
export const ConnectContext = createContext<Flow | null>(null)
function useFlow() {
  const flow = use(ConnectContext)
  if (!flow) throw new Error('Connect steps need their page')
  return flow
}
/** False once this step has gone, so a late answer can’t send anyone anywhere. */
function useHere() {
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => { here.current = false }
  }, [])
  return here
}

function Notices() {
  const { social } = useData()
  const { retry } = useFlow()
  return (
    <>
      {social?.practice && <p className="test-mark">Practice mode. Nothing here contacts Instagram or Google, and every account is made up.</p>}
      {retry && (
        <div className="note stack" role="alert">
          <p>We couldn’t look for an unfinished check.</p>
          <Button look="line" className="small" onClick={retry}>Look again</Button>
        </div>
      )}
    </>
  )
}

const Title = ({ children }: { children: ReactNode }) => <h1 id="connect-title" tabIndex={-1}>{children}</h1>

/** One step: a coloured band with the way back, then a single thing to do. */
function Screen({ title, provider, back, count, art, children }: {
  title: string, provider: SocialProvider, back: Step, count?: 1 | 2, art?: ReactNode, children: ReactNode
}) {
  useTitle(title)
  return (
    <div className={`connect ${provider}`}>
      <div className="connect-band">
        <div className="connect-bar">
          <Link to={stepPath(back)} className="icon-btn" aria-label="Back"><ArrowLeft aria-hidden /></Link>
          {count && <p><span aria-hidden>{count} / 2</span><span className="sr">Step {count} of 2</span></p>}
        </div>
        <div className="connect-art" aria-hidden>{art ?? <PlatformIcon provider={provider} className="huge" />}</div>
      </div>
      <div className="connect-main">
        <Title>{title}</Title>
        <Notices />
        {children}
      </div>
    </div>
  )
}

function Facts({ items }: { items: [icon: ReactNode, text: ReactNode][] }) {
  return <ul className="connect-facts">{items.map(([icon, text], i) => <li key={i}>{icon}<span>{text}</span></li>)}</ul>
}

/** A signed-out visitor keeps their place. A practice account opens right here, and other ways in come back to it. */
function Gate({ step }: { step: Step }) {
  const { demoEnabled, demoOptions, profiles, site, social } = useData()
  const { act } = useStore()
  const [entering, setEntering] = useState('')
  const next = stepPath(step)
  const all = demoEnabled && !site ? (demoOptions ?? profiles).filter(p => p.demo) : []
  const samples = [all.find(p => p.role === 'creator'), all.find(p => p.role === 'brand')].filter(p => p !== undefined)
  const enter = async (id: string) => {
    setEntering(id)
    await act(() => api.demo(id))
    setEntering('')
  }
  // Where a member’s own account connects for real, that comes first and practice is the extra.
  const both = samples.length > 0 && !!social && !social.practice
  const own = (
    <div className="row">
      <Link to={withNext('/login', next)} className={samples.length && !both ? 'btn line' : 'btn accent'}>Log in to connect</Link>
      <Link to={withNext('/join', next)} className="btn line">Join to connect</Link>
    </div>
  )
  return (
    <section className="connect-gate" aria-labelledby="gate-title">
      <h2 id="gate-title">{both ? 'Use your own Featfolk account' : samples.length ? 'Try it with a practice account' : 'Log in to carry on'}</h2>
      {both && <><p>That’s how you connect a real account.</p>{own}<h3>Or practise first</h3></>}
      {samples.length > 0 && (
        <>
          <p>{both && 'Practice accounts only connect made-up ones. '}These people are fictional, and anyone testing this copy shares them. You’ll come straight back here.</p>
          <ul>
            {samples.map(p => (
              <li key={p.id}>
                <button type="button" disabled={!!entering} aria-busy={entering === p.id || undefined} onClick={() => enter(p.id)}>
                  <Face p={p} /><span><b>{p.name}</b><small>Practice {p.role}</small></span><ArrowRight aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <p><Link to={withNext('/login', next)}>More practice accounts</Link></p>
        </>
      )}
      {!both && own}
    </section>
  )
}

/** Nothing here is needed to use Featfolk, so a method that’s off always leaves another way. */
function OtherCheck() {
  const { me, site } = useData()
  if (!site) return null
  return (
    <p>
      {me && !me.demo
        ? <>You can still ask {site.operator} for a <Link to="/settings">name and link check</Link>.</>
        : `Members can still ask ${site.operator} for a name and link check.`}
    </p>
  )
}

const flashes: Record<Result | 'lost', string> = {
  review: '',
  lost: 'We couldn’t find that check in this browser, so nothing was connected. You can start again below.',
  cancelled: 'You stopped before finishing, so nothing was connected.',
  expired: 'That check ran out of time, so nothing was connected. You can start again below.',
  empty: 'We didn’t find an account to connect. Instagram login needs a creator or business account. For YouTube, use the Google account that manages the channel.',
  conflict: 'That account is already connected, here or to another member, so nothing changed. For YouTube, that covers every channel your Google account manages. Disconnect it there first, or choose a different one. If you’ve just done that, try again a little later.',
  unavailable: 'The platform didn’t answer, so nothing was connected. Try again in a few minutes.',
}
export type Flash = { result: Result | 'lost' } | { done: SocialProvider }

const pitches: Record<SocialProvider, string> = {
  instagram: 'Send a short code by message, or log in with a creator or business account.', youtube: 'Pick a channel with the Google account that manages it.',
}

export function Hub({ flash, pending }: { flash: Flash | null, pending: SocialPending | null }) {
  const { me, social, connections = [] } = useData()
  const done = flash && 'done' in flash ? connections.find(c => c.provider === flash.done) : undefined
  const open = providers.filter(p => !connections.some(c => c.provider === p))
  const [lost, setLost] = useState(false)
  const title = done ? 'Connected' : 'Connect your Instagram or YouTube'
  useTitle(done ? 'Connected' : 'Connect accounts')
  return (
    <div className="page connect-hub">
      <header>
        <Title>{title}</Title>
        {done && me
          ? (
            <div role="status">
              <p className="credit">{nameOf(me)} <i>feat.</i> {done.label}</p>
              <p>{!done.visible ? 'It’s private for now. You can put it on your profile whenever you like.' : me.published ? 'It’s on your profile now.' : 'It’ll show once you publish your profile.'}</p>
            </div>
          )
          : <p className="lede">Show people an account you have access to. The platform confirms it, and you decide whether it goes on your profile.</p>}
      </header>
      <Notices />
      {flash && 'result' in flash && flashes[flash.result] && <p className="note" role="status">{flashes[flash.result]}</p>}
      {pending && (
        <div className="note stack">
          <p>You have an unfinished {providerNames[providerOf(pending)]} check.</p>
          <Link to={stepPath(stepFor(pending))} className="btn solid small">Carry on</Link>
        </div>
      )}
      {me && (connections.length > 0 || lost) && (
        <section aria-labelledby="linked-title">
          <h2 id="linked-title">Your accounts</h2>
          <Connections onLost={setLost} />
        </section>
      )}
      {!social && <div className="note stack"><p>Connecting accounts isn’t switched on here.</p><OtherCheck /></div>}
      {social && open.length > 0 && (
        <section aria-label="Choose a platform">
          <ul className="connect-tiles">
            {open.map(p => (
              <li key={p} className={`${p} ${offers(social, p) ? '' : 'off'}`}>
                <PlatformIcon provider={p} className="huge" />
                <div>
                  <h2>{offers(social, p) ? <Link to={stepPath(p)} className="cover">{providerNames[p]}</Link> : providerNames[p]}</h2>
                  <p>{offers(social, p) ? pitches[p] : 'Not available here yet'}</p>
                </div>
                {offers(social, p) && <ArrowRight aria-hidden />}
              </li>
            ))}
          </ul>
          {open.some(p => !offers(social, p)) && <OtherCheck />}
        </section>
      )}
      {social && !me && <Gate step="" />}
      {social && (
        <section className="connect-about" aria-labelledby="about-title">
          <h2 id="about-title">What it does</h2>
          <Facts items={[
            [<Eye aria-hidden />, 'You confirm which account to link. It stays off your profile unless you choose to show it.'],
            [<KeyRound aria-hidden />, 'Featfolk never asks for your Instagram or Google password.'],
            [<Users aria-hidden />, linkScope],
            [<Hash aria-hidden />, countScope],
            [<Unplug aria-hidden />, 'Hiding takes it off your public profile, and disconnecting deletes it from Featfolk. A check lasts up to 28 days, then you do it again.'],
          ]} />
          <p><Link to="/privacy">Read the privacy notice</Link></p>
        </section>
      )}
    </div>
  )
}

/** Google asks for these wherever access to YouTube is explained. */
function YouTubeNotes() {
  return (
    <div className="connect-small">
      <p>
        This uses YouTube API Services. By connecting, you agree to the <Outside href={googleLinks.terms}>YouTube Terms of Service</Outside>. Google explains what it does with your data in the{' '}
        <Outside href={googleLinks.privacy}>Google Privacy Policy</Outside>.
      </p>
      <p>
        You can remove Featfolk’s access at any time in your <Outside href={googleLinks.permissions}>Google account permissions</Outside>. If you cancel, disconnect or run out of time, we ask Google to end it straight away. If Google isn’t answering, we keep trying for up to a day.{' '}
        <Link to="/privacy">Our privacy notice</Link> has the rest.
      </p>
    </div>
  )
}
const youTubeFacts: [ReactNode, ReactNode][] = [
  [<Eye aria-hidden />, 'Featfolk can read the names, IDs and public subscriber counts of the channels you manage.'],
  [<PencilOff aria-hidden />, 'It can’t upload, edit, comment or delete anything.'],
  [<KeyRound aria-hidden />, 'You sign in on Google’s own page. Featfolk never sees your password.'],
  [<RefreshCw aria-hidden />, 'We keep an encrypted access token to check your chosen channel when you confirm it, then once a day, and before a hidden one goes on your profile.'],
  [<ListX aria-hidden />, 'We drop the names and counts of channels you don’t pick. A private matching tag for each one stays until our access ends, so two permissions can’t overlap.'],
]
const instagramFacts: [ReactNode, ReactNode][] = [
  [<Eye aria-hidden />, 'Featfolk reads your account ID, username and follower count, if Instagram gives one.'],
  [<KeyRound aria-hidden />, 'You log in on Instagram’s own page. Featfolk never sees your password.'],
  [<PencilOff aria-hidden />, 'Featfolk can’t post, message or change anything on your account.'],
  [<Unplug aria-hidden />, 'To remove access later, open Instagram Settings, then Website permissions, then Apps and websites.'],
]

export function GuestStep({ step }: { step: Step }) {
  const { social } = useData()
  const provider: SocialProvider = step === 'youtube' ? 'youtube' : 'instagram'
  const name = providerNames[provider]
  return (
    <Screen title={`Connect ${name}`} provider={provider} back="">
      <p className="lede">{pitches[provider]} You confirm the {noun(provider)} first, and it only shows on your profile if you turn that on.</p>
      {offers(social, provider)
        ? <Gate step={step === 'code' ? 'dm' : step} />
        : <div className="note stack"><p>Connecting {name} isn’t available here yet.</p><OtherCheck /></div>}
      <section className="connect-about" aria-labelledby="about-title">
        <h2 id="about-title">{provider === 'youtube' ? 'What Google shares' : 'If you use Instagram login'}</h2>
        <Facts items={provider === 'youtube' ? youTubeFacts : instagramFacts} />
        {provider === 'youtube' && <YouTubeNotes />}
      </section>
    </Screen>
  )
}

/** Asks the service where to sign in, and follows it only to the platform’s own page. */
function LoginForm({ provider, look = 'accent' }: { provider: SocialProvider, look?: 'accent' | 'line' }) {
  const { social } = useData()
  const { ask } = useStore()
  const { go, put } = useFlow()
  const here = useHere()
  const submit = async () => {
    const result = await ask(() => api.startSocial(provider))
    if (!result.ok) return result.message && explain(result)
    if ('url' in result.data) {
      // They may have gone back, or this tab may belong to someone else by now.
      if (!here.current) return null
      const url = social?.practice ? undefined : authorizeUrl(provider, result.data.url)
      if (!url) return 'We don’t recognise that sign-in address, so we stopped. Nothing was connected.'
      leaveFor(url)
      return null
    }
    put(result.data)
    if (here.current) go(stepFor(result.data))
    return null
  }
  const label = provider === 'youtube'
    ? social?.practice ? 'Continue with a practice channel' : 'Continue with Google'
    : social?.practice ? 'Continue with a practice login' : 'Continue with Instagram login'
  const google = provider === 'youtube' && !social?.practice
  return (
    <Form onSubmit={submit}>
      {busy => (
        <Button type="submit" look={google ? 'google' : look} className="big wide" busy={busy}>
          {google && <img src={googleG} alt="" width={200} height={204} />}{label}
        </Button>
      )}
    </Form>
  )
}

function SafetySheet({ onClose }: { onClose: () => void }) {
  const { social } = useData()
  return (
    <Dialog title="Is Instagram login safe?" className="sheet-up roomy" onClose={onClose}>
      <p>{social?.practice ? 'On a live site, you’d approve this on Instagram’s own page. Here, nothing opens.' : 'You approve it on Instagram’s own page. Check the address there before you log in.'}</p>
      <Facts items={instagramFacts} />
      <LoginForm provider="instagram" />
    </Dialog>
  )
}

export function InstagramStep() {
  const { social } = useData()
  const [safety, setSafety] = useState(false)
  const none = !offers(social, 'instagram')
  return (
    <Screen title="Connect Instagram" provider="instagram" back="">
      {none
        ? <div className="note stack"><p>Connecting Instagram isn’t available here yet.</p><OtherCheck /></div>
        : (
          <>
            <p className="lede">Pick a way to show you have access. Featfolk never asks for your Instagram password.</p>
            <div className="connect-ways">
              <section aria-labelledby="way-dm">
                <h2 id="way-dm">Send a message</h2>
                {social?.dm
                  ? (
                    <>
                      <p>You don’t need a creator or business account. Send a short code from Instagram, and Instagram tells us which account it came from. Some accounts can’t send messages, and it can take a few minutes.</p>
                      <Link to={stepPath('dm')} className="btn accent big wide">Continue with a DM</Link>
                    </>
                  )
                  : <p className="note">Messages aren’t available here yet.</p>}
              </section>
              <p className="connect-or" aria-hidden>or</p>
              <section aria-labelledby="way-login">
                <h2 id="way-login">Log in with Instagram</h2>
                {social?.instagram
                  ? (
                    <>
                      <p>For creator and business accounts. {social.practice ? 'Here, no Instagram page opens.' : 'You approve it on Instagram’s own page.'}</p>
                      <LoginForm provider="instagram" look={social.dm ? 'line' : 'accent'} />
                      <button type="button" className="link" onClick={() => setSafety(true)}>Is this safe?</button>
                    </>
                  )
                  : <p className="note">Instagram login isn’t available here yet.</p>}
              </section>
            </div>
          </>
        )}
      {safety && <SafetySheet onClose={() => setSafety(false)} />}
    </Screen>
  )
}

export function YouTubeStep() {
  const { social } = useData()
  return (
    <Screen title="Connect YouTube" provider="youtube" back="">
      {offers(social, 'youtube')
        ? (
          <>
            <p className="lede">Pick a channel with the Google account that manages it. You confirm the channel first, and it only shows on your profile if you turn that on.</p>
            <LoginForm provider="youtube" />
            <p className="hint">This links a channel to your profile. It isn’t a way to log in to Featfolk.</p>
            <section className="connect-about" aria-labelledby="about-title">
              <h2 id="about-title">What Google shares</h2>
              <Facts items={youTubeFacts} />
              <YouTubeNotes />
            </section>
          </>
        )
        : <div className="note stack"><p>Connecting YouTube isn’t available here yet.</p><OtherCheck /></div>}
    </Screen>
  )
}

/** Where to find the username, without copying anyone’s app. */
const PhoneName = () => (
  <div className="phone">
    <p><span>your.username</span><ChevronDown /></p>
    <div><i /><span><b /><b /><b /></span></div>
  </div>
)
const PhoneChat = () => <div className="phone chat"><b><i /><i /><i /><i /><i /><i /></b><span /></div>

/** Starts a message check, or replaces the last one. */
function useCode() {
  const { ask } = useStore()
  const { go, put } = useFlow()
  const here = useHere()
  return async (username: string) => {
    const result = await ask(() => api.startSocialDm(username))
    if (!result.ok) return result.message && explain(result)
    put(result.data)
    if (here.current) go('code')
    return null
  }
}

function LoginInstead() {
  const { social } = useData()
  if (!social?.instagram) return null
  return <p><Link to={stepPath('instagram')} className="connect-switch">Use Instagram login instead <ArrowRight aria-hidden /></Link></p>
}

export function NameStep({ typed, onType }: { typed: string, onType: (typed: string) => void }) {
  const { social } = useData()
  const start = useCode()
  const [tried, setTried] = useState(false)
  const username = instagramName(typed)
  const submit = () => {
    setTried(true)
    return username ? start(username) : false
  }
  return (
    <Screen title="What’s your Instagram username?" provider="instagram" back="instagram" count={1} art={<PhoneName />}>
      {social?.dm
        ? (
          <Form onSubmit={submit}>
            {busy => (
              <>
                <Text
                  label="Username or profile link" value={typed} onChange={onType} max={300} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="@yourname"
                  hint={social.practice ? 'This is practice, so make one up. Don’t use a real person’s.' : 'It’s at the top of your Instagram profile. You’ll send a message from this account.'}
                  error={tried && !username ? typed.trim() ? 'That doesn’t look like a username or a link to a profile.' : 'Add your username or profile link.' : undefined}
                />
                <Button type="submit" look="accent" className="big wide" busy={busy}>Get my code</Button>
              </>
            )}
          </Form>
        )
        : <div className="note stack"><p>Messages aren’t available here yet.</p><OtherCheck /></div>}
      <LoginInstead />
    </Screen>
  )
}

/** Quiet on purpose. A screen reader can find it, but isn’t told every minute. */
function TimeLeft({ until }: { until: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [])
  const left = Math.min(10, Math.ceil((Date.parse(until) - now) / 60_000))
  return <p className="connect-time"><Timer aria-hidden />{left > 1 ? `Works for about ${left} more minutes` : 'Runs out very soon'}</p>
}

function CancelCheck({ attempt }: { attempt: SocialPending }) {
  const { cancel } = useFlow()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const press = async () => {
    setBusy(true)
    setProblem(await cancel(attempt))
    setBusy(false)
  }
  return (
    <div>
      <Button look="quiet" busy={busy} onClick={press}>Cancel this check</Button>
      {problem && <p className="error" role="alert">{problem}</p>}
    </div>
  )
}

export function CodeStep({ dm }: { dm: SocialDm }) {
  const { social } = useData()
  const { ask } = useStore()
  const { go, put, lapse } = useFlow()
  const here = useHere()
  const [ticked, setTicked] = useState(false)
  const [tried, setTried] = useState(false)
  const [late, setLate] = useState('')
  const inbox = social?.dm?.handle ?? 'our inbox'
  const url = social?.practice ? undefined : inboxUrl(social?.dm?.url)
  const sent = ticked || dm.received
  const practise = async () => {
    const result = await ask(() => api.practiceSocialDm(dm.id))
    if (result.ok) put(result.data)
    else if (result.code === 'SOCIAL_EXPIRED') lapse(dm)
    else return result.message && explain(result)
    return null
  }
  const verify = async () => {
    setTried(true)
    setLate('')
    if (!sent) return false as const
    const result = await ask(() => api.verifySocialDm(dm.id))
    if (result.ok) {
      put(result.data)
      if (here.current) go(stepFor(result.data), true)
    } else if (result.code === 'SOCIAL_EXPIRED') lapse(dm)
    else if (result.code === 'DM_WAITING') setLate(explain(result))
    else return result.message && explain(result)
    return null
  }
  return (
    <Screen title="Send this code on Instagram" provider="instagram" back="dm" count={2} art={<PhoneChat />}>
      <section className="slip" aria-label="Your message">
        <dl>
          <div><dt>From</dt><dd>{dm.handle}</dd></div>
          <div><dt>To</dt><dd>{inbox}</dd></div>
        </dl>
        <CopyText text={dm.code} label="Copy code" />
        <TimeLeft until={dm.expiresAt} />
      </section>
      <p>{social?.practice ? 'On a live site, you’d send this from your own Instagram. Here, the button below stands in for that.' : 'Send the code exactly as it is, with nothing else in the message. Then come back here.'}</p>
      {social?.practice
        ? !dm.received && <Form onSubmit={practise}>{busy => <Button type="submit" look="line" className="big wide" busy={busy}>{!busy && <Send aria-hidden />}Send practice message</Button>}</Form>
        : url
          ? <a href={url} target="_blank" rel="noopener noreferrer" className="btn line big wide">Open {inbox} on Instagram <ArrowUpRight aria-hidden /><span className="sr"> (opens in a new tab)</span></a>
          : <p className="note">In Instagram, search for {inbox} and send the code as a message.</p>}
      <Form onSubmit={verify}>
        {busy => (
          <>
            <p role="status" className={dm.received || late ? 'note' : 'sr'}>
              {dm.received ? social?.practice ? 'Your practice message arrived.' : 'We’ve got your message.' : late && `${late} Check that you sent it from ${dm.handle} to ${inbox}, then try again.`}
            </p>
            <Check
              label={`I’ve sent the code to ${inbox}`} checked={sent} onChange={setTicked}
              error={tried && !sent ? 'Send the message first, then tick this.' : undefined}
            />
            <Button type="submit" look="accent" className="big wide" busy={busy}>Verify code</Button>
          </>
        )}
      </Form>
      <p className="hint">Only send this code because you asked for it here. Never send anyone a login or security code, including us.</p>
      <div className="connect-out">
        <LoginInstead />
        <CancelCheck attempt={dm} />
      </div>
    </Screen>
  )
}

export function EndedStep({ ended }: { ended: SocialPending }) {
  const start = useCode()
  const provider = providerOf(ended)
  const username = ended.kind === 'dm' && instagramName(ended.handle)
  return (
    <Screen title={ended.kind === 'dm' ? 'That code ran out' : 'That check ran out'} provider={provider} back={provider}>
      <p className="lede">Checks last ten minutes, to keep them safe. Nothing was connected.</p>
      {username
        ? (
          <>
            <p>If you already sent the old code, that’s fine. Send the new one too.</p>
            <Form onSubmit={() => start(username)}>{busy => <Button type="submit" look="accent" className="big wide" busy={busy}>Get a new code</Button>}</Form>
            <p><Link to={stepPath('dm')}>Use a different username</Link></p>
            <LoginInstead />
          </>
        )
        : <Link to={stepPath(provider)} className="btn accent big wide">Start again</Link>}
    </Screen>
  )
}

export function LinkedStep({ c }: { c: SocialConnection }) {
  return (
    <Screen title={`Connect ${providerNames[c.provider]}`} provider={c.provider} back="">
      <p className="lede">You’re already connected to <b>{c.label}</b>. {c.practice && <PracticeTag />}</p>
      <p>You can have one {providerNames[c.provider]} {c.provider === 'youtube' ? 'channel' : 'account'} at a time. To use a different one, disconnect it first.</p>
      <Link to={stepPath('')} className="btn solid big">Manage your accounts</Link>
    </Screen>
  )
}

/** The member and the platform, on the same bill. */
function Bill({ provider }: { provider: SocialProvider }) {
  const { me } = useData()
  return <div className="bill"><Face p={me ?? undefined} /><span>feat.</span><PlatformIcon provider={provider} /></div>
}

export function ChannelStep({ review, choice, onPick }: { review: SocialReview, choice: number | null, onPick: (choice: number) => void }) {
  const { go } = useFlow()
  const group = useId()
  const [tried, setTried] = useState(false)
  const provider = providerOf(review)
  const what = noun(provider)
  const missing = tried && choice === null
  const submit = () => {
    setTried(true)
    if (choice === null) return false
    go('review')
    return Promise.resolve(null)
  }
  return (
    <Screen title={`Which ${what}?`} provider={provider} back={provider} art={<Bill provider={provider} />}>
      <p className="lede">{providerNames[provider]} says you have access to these. Pick one for Featfolk. We drop the names and counts of the rest after this check.</p>
      <Form onSubmit={submit}>
        {busy => (
          <>
            <fieldset className="choice cards connect-choices" aria-describedby={missing ? group + 'e' : undefined}>
              <legend className="sr">Your {what}s</legend>
              <div>
                {review.choices.map((one, i) => (
                  <label key={i}>
                    <input type="radio" name={group} checked={choice === i} aria-invalid={missing ? true : undefined} onChange={() => onPick(i)} />
                    <span>{one.label}</span>{audience(one) && <small>{audience(one)}</small>}
                  </label>
                ))}
              </div>
              {missing && <p className="error" id={group + 'e'}>Pick {what === 'account' ? 'an' : 'a'} {what}.</p>}
            </fieldset>
            <Button type="submit" look="accent" className="big wide" busy={busy}>Review this {what}</Button>
          </>
        )}
      </Form>
      <CancelCheck attempt={review} />
    </Screen>
  )
}

function Account({ one }: { one: SocialIdentity }) {
  const { social } = useData()
  const url = social?.practice ? undefined : accountUrl(one.provider, one.url)
  const size = audience(one)
  return (
    <div className="connect-account">
      <PlatformIcon provider={one.provider} />
      <div>
        <p><strong>{one.label}</strong> {social?.practice && <PracticeTag />}</p>
        <p className="meta">{providerNames[one.provider]}{size && `, ${size} at this check`}</p>
        {url && <p className="meta"><Outside href={url}>Open on {providerNames[one.provider]}</Outside></p>}
      </div>
    </div>
  )
}

export function ReviewStep({ review, choice, onConnect }: { review: SocialReview, choice: number, onConnect: (visible: boolean) => Promise<string | null> }) {
  const me = useMe()
  const { social } = useData()
  const [visible, setVisible] = useState(false)
  const provider = providerOf(review)
  const one = review.choices[choice]
  if (!one) return <EndedStep ended={review} />
  return (
    <Screen title="Is this the right account?" provider={provider} back={review.choices.length > 1 ? 'choose' : provider} art={<Bill provider={provider} />}>
      <Account one={one} />
      <Form onSubmit={() => onConnect(visible)}>
        {busy => (
          <>
            <Switch
              label="Show on my public profile" checked={visible} onChange={setVisible}
              note={!visible
                ? 'Off. Only you will see it.'
                : `${me.published ? 'Anyone who opens your profile' : 'Your profile is private now. Once you publish it, anyone'} will see the ${audience(one) ? 'name, audience and date' : 'name and date'}${social?.practice ? ', marked as practice' : ''}.`}
            />
            <Button type="submit" look="accent" className="big wide" busy={busy}>Connect account</Button>
          </>
        )}
      </Form>
      <CancelCheck attempt={review} />
      <section className="connect-about" aria-labelledby="about-title">
        <h2 id="about-title">Before you connect</h2>
        <Facts items={[
          [<Users aria-hidden />, social?.practice ? 'This only shows how linking works. A practice account proves nothing about anyone.' : `It shows that you, ${first(me.name)}, had access today. ${linkScope}`],
          [<Eye aria-hidden />, 'Hiding takes it off your public profile, and disconnecting deletes it from Featfolk. Do either here or in settings.'],
          ...(social?.practice ? [] : [[<RefreshCw aria-hidden />, provider === 'youtube'
            ? 'We check with Google again when you connect, then once a day, and before a hidden link goes on your profile. If you no longer manage the channel, the link is deleted.'
            : 'If you change your Instagram username, this link goes out of date. Disconnect it, then do a fresh check.'] satisfies [ReactNode, ReactNode]]),
          [<Timer aria-hidden />, 'It lasts up to 28 days, then it’s deleted until you check again.'],
        ]} />
      </section>
    </Screen>
  )
}
