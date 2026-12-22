import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Bell, Bookmark, CalendarDays, Compass, House, Link2, Megaphone, Menu as MenuIcon, MessageCircle, Settings, UserRound, Wallet } from 'lucide-react'
import { api } from '../../../shared/api.ts'
import { withoutReturn } from '../lib/checkout.ts'
import { withNext } from '../lib/format.ts'
import { useLanguage, useT } from '../lib/language.tsx'
import { describe } from '../lib/notices.ts'
import { useData, useStore } from '../lib/store.tsx'
import { Contact, TermsGate } from './consent.tsx'
import { Face } from './people.tsx'
import { Dialog, holdsText, LeaveGuard, Menu, Toasts, useClickFocus } from './ui.tsx'

export function Wordmark() {
  return <span className="wordmark">feat<i>.</i>folk</span>
}

export function useLogout() {
  const { act } = useStore()
  const navigate = useNavigate()
  // Leave the private page first, so signing out never bounces through the login screen.
  return async () => {
    // Typed text gets its warning. Signing out then waits for the answer.
    if (holdsText()) return navigate('/', { state: { logout: true } })
    await navigate('/')
    await act(api.logout, 'Logged out')
  }
}

/** Finishes signing out once someone has agreed to leave their unsent text. */
function useLeaving() {
  const { act } = useStore()
  const navigate = useNavigate()
  const { pathname, state } = useLocation()
  const leaving = pathname === '/' && !!(state as { logout?: boolean } | null)?.logout
  useEffect(() => {
    if (!leaving) return
    // Taken out of the history first, so coming back to this entry never signs anyone out again.
    void navigate('/', { replace: true, state: null })
    void act(api.logout, 'Logged out')
  }, [leaving, act, navigate])
}

const legalLinks = [['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/support', 'Support']] as const
const publicLinks = [['/creators', 'Creators'], ['/brands', 'Brands'], ['/briefs', 'Casting calls']] as const

type Section = { to: string, text: string, Icon: typeof House, on: boolean, unread?: number, short?: string }
/** Every place a member works, in one order for both the side menu and the phone tabs. */
function useSections(): Section[] {
  const { me, collabs } = useData()
  const { pathname } = useLocation()
  if (!me) return []
  const own = `/p/${me.handle}`
  const at = (...paths: string[]) => paths.some(p => pathname === p || pathname.startsWith(p + '/'))
  const profile = at(own, '/workspace/profile')
  return [
    { to: '/workspace', text: 'Home', Icon: House, on: pathname === '/workspace' },
    { to: '/creators', text: 'Discover', Icon: Compass, on: at('/creators', '/brands', '/propose', '/p') && !profile },
    { to: '/briefs', text: 'Casting calls', short: 'Calls', Icon: Megaphone, on: at('/briefs', '/campaigns') },
    { to: '/bookings', text: 'Bookings', Icon: CalendarDays, on: at('/bookings') },
    { to: '/inbox', text: 'Messages', Icon: MessageCircle, on: at('/inbox'), unread: collabs.filter(c => c.unread).length },
    { to: '/wallet', text: 'Wallet', Icon: Wallet, on: at('/wallet') },
    { to: own, text: 'Profile', Icon: UserRound, on: profile },
  ]
}

function SectionLink({ to, text, Icon, on, unread = 0 }: Section) {
  const t = useT()
  return <Link to={to} className={on ? 'active' : undefined} aria-current={on ? 'page' : undefined}><Icon aria-hidden /><span>{t(text)}</span><Unread n={unread} /></Link>
}

/** Fetches the menu's pages shortly after sign-in, so a click never waits on a slow or dropped connection. */
function useReadySections() {
  useEffect(() => {
    const later = setTimeout(() => void Promise.allSettled([
      import('../pages/Bookings.tsx'), import('../pages/Wallet.tsx'), import('../pages/Notifications.tsx'),
      import('../pages/Inbox.tsx'), import('../pages/Calls.tsx'), import('../pages/Campaigns.tsx'),
    ]), 1200)
    return () => clearTimeout(later)
  }, [])
}

function SideMenu() {
  const t = useT()
  useReadySections()
  const { social } = useData()
  const sections = useSections()
  return (
    <nav aria-label="Your account" className="side">
      <div>{sections.map(s => <SectionLink key={s.to} {...s} />)}</div>
      <div className="side-more">
        <NavLink to="/saved"><Bookmark aria-hidden /><span>{t('Saved')}</span></NavLink>
        {social && <NavLink to="/connect"><Link2 aria-hidden /><span>{t('Connect accounts')}</span></NavLink>}
        <NavLink to="/settings"><Settings aria-hidden /><span>{t('Settings')}</span></NavLink>
      </div>
    </nav>
  )
}

/** The directory and the calls board each have a few sides. Links, so each one has its own address. */
function Sides({ label, links }: { label: string, links: [to: string, text: string][] }) {
  const t = useT()
  return <nav aria-label={label} className="sides">{links.map(([to, text]) => <NavLink key={to} to={to} end>{t(text)}</NavLink>)}</nav>
}
export function DiscoverTabs() {
  return useData().me && <Sides label="Discover" links={[['/creators', 'Creators'], ['/brands', 'Brands']]} />
}
export function CallTabs() {
  const { me, briefs, collabs } = useData()
  if (!me) return null
  const mine = briefs.filter(b => b.ownerId === me.id).length
  const sent = collabs.filter(c => c.briefId && c.senderId === me.id).length
  return <Sides label="Casting calls" links={[['/briefs', 'Open calls'], ['/briefs/yours', `Your calls (${mine})`], ...(me.role === 'creator' ? [['/briefs/applied', `Applied (${sent})`] as [string, string]] : [['/campaigns', 'Campaigns'] as [string, string]])]} />
}

function Unread({ n }: { n: number }) {
  return n ? <>{' '}<span className="badge">{n}</span>{' '}<span className="sr">unread</span></> : null
}

function Header() {
  const { t, language, choose } = useLanguage()
  const { me, site, social, notices = [] } = useData()
  const sections = useSections()
  const [open, setOpen] = useState(false)
  const logout = useLogout()
  const { pathname } = useLocation()
  const [shownAt, setShownAt] = useState(pathname)
  if (shownAt !== pathname) {
    setShownAt(pathname)
    setOpen(false)
  }
  return (
    <header className="top">
      <Link to="/" className="brand" aria-label="feat.folk home"><Wordmark /></Link>
      {!me && (
        <nav aria-label="Main" className="top-nav">
          {publicLinks.map(([to, text]) => <NavLink key={to} to={to}>{text}</NavLink>)}
        </nav>
      )}
      {me ? (
        <div className="top-side">
          <NavLink to="/notifications" className="icon-btn bell" title="Notifications"><Bell aria-hidden /><span className="sr">{t('Notifications')}</span><Unread n={notices.filter(n => !n.read).length} /></NavLink>
          <Menu label="Account" className="face-btn" trigger={<Face p={me} />}>
            <p>{me.name}</p>
            <Link to={`/p/${me.handle}`}>{t('View profile')}</Link>
            <Link to="/workspace/profile">{t('Edit profile')}</Link>
            {social && <Link to="/connect">{t('Connect accounts')}</Link>}
            <Link to="/settings">{t('Settings')}</Link>
            {site && <Link to="/support">{t('Support')}</Link>}
            <button type="button" lang={language === 'hi' ? 'en' : 'hi'} onClick={() => choose(language === 'hi' ? 'en' : 'hi')}>{language === 'hi' ? 'English' : 'हिन्दी'}</button>
            <button type="button" onClick={logout}>{t('Log out')}</button>
          </Menu>
        </div>
      ) : (
        <div className="top-side">
          <Link to="/login" className="wide-only">Log in</Link>
          <Link to="/join" className="btn solid small">Join</Link>
        </div>
      )}
      <button type="button" className={`icon-btn narrow-only ${me ? 'member-menu' : ''}`} aria-label="Open menu" onClick={() => setOpen(true)}><MenuIcon aria-hidden /></button>
      {open && (
        <Dialog title="Menu" className="sheet-menu" onClose={() => setOpen(false)}>
          <nav aria-label="Menu">
            {publicLinks.map(([to, text]) => <Link key={to} to={to}>{text}</Link>)}
            {me
              ? <>{sections.filter(s => ['Wallet', 'Profile'].includes(s.text)).map(s => <Link key={s.to} to={s.to}>{t(s.text)}</Link>)}<Link to="/saved">{t('Saved')}</Link><Link to="/settings">{t('Settings')}</Link></>
              : <Link to="/login">Log in</Link>}
            <Link to="/how-it-works" className="lesser">How offers work</Link>
            {social && <Link to="/connect" className="lesser">Connect accounts</Link>}
            {site && legalLinks.map(([to, text]) => <Link key={to} to={to} className="lesser">{text}</Link>)}
          </nav>
        </Dialog>
      )}
      {me && pathname !== '/onboarding' && (
        <nav aria-label="Shortcuts" className="tabs">
          {sections.slice(0, 5).map(s => <SectionLink key={s.to} {...s} text={s.short ?? s.text} />)}
        </nav>
      )}
    </header>
  )
}

/** Practice and test modes are named on every page, before anything else. */
function SiteNotice() {
  const { site } = useData()
  const test = site?.payments === 'test'
  if (!site?.rehearsal && !test) return null
  return (
    <aside className="site-notice" aria-label="Site notice">
      {site.rehearsal && <span><b>Rehearsal site.</b> For practice only. Nothing here is a real offer or agreement.</span>}
      {test && <span><b>Test payments.</b> No real money moves.</span>}
    </aside>
  )
}

function Footer({ slim }: { slim: boolean }) {
  const { me, demoEnabled, site, social } = useData()
  return (
    <footer className={slim ? 'foot slim' : 'foot'}>
      <nav aria-label="Footer">
        {publicLinks.map(([to, text]) => <Link key={to} to={to}>{text}</Link>)}
        <Link to="/how-it-works">How offers work</Link>
        {social && <Link to="/connect">Connect accounts</Link>}
        {!me && <Link to="/creator/signup">Join as a creator</Link>}
        {!me && <Link to="/brand/signup">Join as a brand</Link>}
        {site && legalLinks.map(([to, text]) => <Link key={to} to={to}>{text}</Link>)}
      </nav>
      {!slim && <p className="foot-mark" aria-hidden><Wordmark /></p>}
      {site
        ? <p className="fine">Run by {site.operator}, <Contact site={site} />. Featfolk doesn’t hold or guarantee payments. Stock photos on this site are illustrations, not members.</p>
        : (
          <p className="fine">
            {demoEnabled && 'The sample people, brands and briefs here are fictional. '}Payments happen directly between members, outside Featfolk.
          </p>
        )}
    </footer>
  )
}

/** Says what just arrived, once, unless they’re already looking at it. The bell keeps the rest. */
function useArrivals() {
  const { data, say } = useStore()
  const { pathname } = useLocation()
  const known = useRef<{ who: string, ids: Set<string> }>(undefined)
  useEffect(() => {
    if (!data?.me || !data.notices) {
      known.current = undefined
      return
    }
    const before = known.current
    known.current = { who: data.me.id, ids: new Set(data.notices.map(n => n.id)) }
    if (before?.who !== data.me.id || pathname === '/notifications') return
    const news = data.notices.filter(n => !n.read && !before.ids.has(n.id) && pathname !== `/inbox/${n.collabId}`)
    if (news.length) say(news.length > 1 ? `${news.length} new notifications` : describe(news[0], data).text)
  }, [data, pathname, say])
}

/** Moves focus to new content after navigation, except inside a profile's own viewer. */
function useRouteFocus() {
  const { pathname } = useLocation()
  const area = pathname.replace(/^(\/p\/[^/]+)\/work\/.*/, '$1')
  const last = useRef(area)
  // In the same commit as the new page, so it can’t pull focus out of a field someone has already reached.
  useLayoutEffect(() => {
    if (last.current === area) return
    last.current = area
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [area])
}

export function Layout() {
  useRouteFocus()
  useClickFocus()
  useArrivals()
  useLeaving()
  const { data, failure, arrivals, refresh } = useStore()
  const { pathname, search } = useLocation()
  const clean = withoutReturn(search)
  if (clean !== search) return <Navigate to={pathname + clean} replace />
  if (!data) {
    return (
      <main id="main" tabIndex={-1} className="boot">
        <Wordmark />
        {failure ? (
          <>
            <h1>We can’t load the lineup</h1>
            <p role="alert">{failure}</p>
            <button type="button" className="btn solid" onClick={() => void refresh()}>Try again</button>
          </>
        ) : <p role="status" className="boot-line"><span className="sr">Loading</span></p>}
      </main>
    )
  }
  // A different account starts every page and menu afresh. The recovery page alone lasts through a sign-out, because a
  // reset signs this browser out while its new code is still on screen. Anyone signing in replaces it, and it can’t come back after they leave.
  const who = data.me?.id ?? 'guest'
  const bare = /^\/(inbox|onboarding|creator\/|brand\/|login|join)/.test(pathname)
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <SiteNotice />
      <Header key={who} />
      {failure && data.me && (
        <p className="offline" role="status">{failure} <button type="button" className="link" onClick={() => void refresh()}>Reconnect</button></p>
      )}
      {/* The same frame for guests, so signing out never rebuilds a page that has to outlast it. */}
      <div className="shell">
        {data.me && <SideMenu key={who} />}
        <div className="shell-main">
          <main id="main" tabIndex={-1} className={data.me ? 'with-tabs' : undefined}>
            <Suspense fallback={<p role="status" className="page-wait"><span className="sr">Loading</span></p>}><Outlet key={/^\/(creator|brand)\/recover/.test(pathname) ? `recover ${arrivals}` : who} /></Suspense>
          </main>
          {!bare && <Footer slim={/^\/(workspace|campaigns|bookings|wallet|notifications|saved|settings|connect|propose|briefs\/(new|yours|applied|.+\/apply))/.test(pathname)} />}
        </div>
      </div>
      {data.site && data.me && data.termsAccepted === false && !/^\/(terms|privacy)\/?$/.test(pathname) && <TermsGate key={'gate' + who} site={data.site} />}
      <LeaveGuard key={'leave' + who} />
      <Toasts />
    </>
  )
}

export function MembersOnly() {
  const { me } = useData()
  const { exit } = useStore()
  const { pathname, search } = useLocation()
  return me ? <Outlet /> : <Navigate to={exit ?? withNext('/login', pathname + search)} replace />
}

export function useTitle(title: string) {
  const unread = useStore().data?.notices?.filter(n => !n.read).length
  useEffect(() => { document.title = (unread ? `(${unread}) ` : '') + (title ? `${title} | Featfolk` : 'Featfolk, find your feat.') }, [title, unread])
}

export function Page({ title, heading = title, intro, children, className = '', aside }: {
  title: string, heading?: ReactNode, intro?: ReactNode, children: ReactNode, className?: string, aside?: ReactNode
}) {
  const t = useT()
  useTitle(title)
  return (
    <div className={`page ${className}`}>
      <div className="page-head"><div><h1>{typeof heading === 'string' ? t(heading) : heading}</h1>{intro && <p>{intro}</p>}</div>{aside}</div>
      {children}
    </div>
  )
}
