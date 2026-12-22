import { Component, lazy } from 'react'
import type { ReactNode } from 'react'
import { LazyMotion, MotionConfig } from 'motion/react'
import { Navigate, Route, Routes, ScrollRestoration } from 'react-router-dom'
import { Layout, MembersOnly } from './components/layout.tsx'
import { LanguageProvider } from './lib/language.tsx'
import { StoreProvider } from './lib/store.tsx'
import { Landing } from './pages/Landing.tsx'
import { Briefs, Directory } from './pages/Discover.tsx'
import { ProfilePage } from './pages/Profile.tsx'
import { BriefPage } from './pages/Brief.tsx'
import { Doors, Entry } from './pages/Entry.tsx'
import { Recover } from './pages/Recover.tsx'
import { AccountClosed, HowItWorks, NotFound } from './pages/Static.tsx'

const Onboarding = lazy(() => import('./pages/Onboarding.tsx'))
const Workspace = lazy(() => import('./pages/Workspace.tsx'))
const ProfileEditor = lazy(() => import('./pages/ProfileEditor.tsx'))
const NewBrief = lazy(() => import('./pages/NewBrief.tsx'))
const Propose = lazy(() => import('./pages/Offer.tsx').then(m => ({ default: m.Propose })))
const Apply = lazy(() => import('./pages/Offer.tsx').then(m => ({ default: m.Apply })))
const InboxPage = lazy(() => import('./pages/Inbox.tsx'))
const Bookings = lazy(() => import('./pages/Bookings.tsx'))
const Wallet = lazy(() => import('./pages/Wallet.tsx'))
const Notifications = lazy(() => import('./pages/Notifications.tsx'))
const YourCalls = lazy(() => import('./pages/Calls.tsx').then(m => ({ default: m.YourCalls })))
const Applied = lazy(() => import('./pages/Calls.tsx').then(m => ({ default: m.Applied })))
const Campaigns = lazy(() => import('./pages/Campaigns.tsx').then(m => ({ default: m.Campaigns })))
const CampaignPage = lazy(() => import('./pages/Campaigns.tsx').then(m => ({ default: m.CampaignPage })))
const Saved = lazy(() => import('./pages/Saved.tsx'))
const Settings = lazy(() => import('./pages/Settings.tsx'))
const Connect = lazy(() => import('./pages/Connect.tsx'))
const Support = lazy(() => import('./pages/Support.tsx'))
const Terms = lazy(() => import('./pages/Legal.tsx').then(m => ({ default: m.Terms })))
const Privacy = lazy(() => import('./pages/Legal.tsx').then(m => ({ default: m.Privacy })))

const animate = () => import('./lib/animate.ts').then(m => m.default)

export class Boundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() {
    return { broken: true }
  }
  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="boot">
        <h1>Something broke on this page</h1>
        <p>Nothing you sent was lost. Reload to carry on.</p>
        <button type="button" className="btn solid" onClick={() => location.reload()}>Reload</button>
      </main>
    )
  }
}

/** Render inside a data router, on a catch-all route. */
export function App() {
  return (
    <Boundary>
      <LazyMotion features={animate} strict><MotionConfig reducedMotion="user">
        <LanguageProvider><StoreProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Landing />} />
              <Route path="creators" element={<Directory key="creator" role="creator" />} />
              <Route path="brands" element={<Directory key="brand" role="brand" />} />
              <Route path="briefs" element={<Briefs />} />
              <Route path="briefs/:id" element={<BriefPage />} />
              <Route path="p/:handle" element={<ProfilePage />} />
              <Route path="p/:handle/work/:n" element={<ProfilePage />} />
              <Route path="join" element={<Doors key="join" />} />
              <Route path="login" element={<Doors key="login" login />} />
              {(['creator', 'brand'] as const).map(role => (
                <Route key={role} path={role}>
                  <Route index element={<Navigate to="signup" replace />} />
                  <Route path="login" element={<Entry key={role + 'login'} role={role} login />} />
                  <Route path="signup" element={<Entry key={role + 'signup'} role={role} />} />
                  <Route path="recover" element={<Recover key={role + 'recover'} role={role} />} />
                </Route>
              ))}
              <Route path="how-it-works" element={<HowItWorks />} />
              <Route path="terms" element={<Terms />} />
              <Route path="privacy" element={<Privacy />} />
              <Route path="support" element={<Support />} />
              <Route path="connect" element={<Connect />} />
              <Route path="account-closed" element={<AccountClosed />} />
              <Route element={<MembersOnly />}>
                <Route path="onboarding" element={<Onboarding />} />
                <Route path="workspace" element={<Workspace />} />
                <Route path="workspace/profile" element={<ProfileEditor />} />
                <Route path="briefs/new" element={<NewBrief />} />
                <Route path="briefs/yours" element={<YourCalls />} />
                <Route path="briefs/applied" element={<Applied />} />
                <Route path="campaigns" element={<Campaigns />} />
                <Route path="campaigns/:id" element={<CampaignPage />} />
                <Route path="bookings" element={<Bookings />} />
                <Route path="wallet" element={<Wallet />} />
                <Route path="notifications" element={<Notifications />} />
                <Route path="briefs/:id/apply" element={<Apply />} />
                <Route path="propose/:handle" element={<Propose />} />
                <Route path="inbox" element={<InboxPage />} />
                <Route path="inbox/:id" element={<InboxPage />} />
                <Route path="saved" element={<Saved />} />
                <Route path="settings" element={<Settings />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          <ScrollRestoration />
        </StoreProvider></LanguageProvider>
      </MotionConfig></LazyMotion>
    </Boundary>
  )
}
