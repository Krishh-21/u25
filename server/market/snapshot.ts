import type { LaunchSite, Profile, Snapshot } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { blankProfile, listPeople } from '../people/profiles.ts'
import { listBriefs } from './briefs.ts'
import { inbox, other, reviews } from './history.ts'
import { notices } from './notices.ts'
import { contactRules } from './safety.ts'
import { listCampaigns } from './campaigns.ts'
import { draftsFor } from './drafts.ts'
import { resultsFor } from './results.ts'
import { currentSignals } from './signals.ts'
import { sampleOptions } from '../sample/people.ts'
import { checkedIds, trustDetails } from '../trust/index.ts'
import { projectLinks } from '../social/links.ts'
import { accepted, verified } from '../people/ownership.ts'
import { paymentSummary, payoutLinked } from '../payments/access.ts'

function limited(p: Profile): Profile {
  return {
    ...blankProfile('@' + p.handle),
    id: p.id,
    handle: p.handle,
    role: p.role,
    demo: p.demo,
    completed: 0,
    available: false,
    accepts: [],
  }
}

/** The public catalog and the signed-in participant's private work are projected separately. */
export function snapshot(
  store: Store,
  id: string | undefined,
  demoEnabled: boolean,
  site?: LaunchSite,
  practice = demoEnabled || !!site?.rehearsal,
): Snapshot {
  const { blocked, hidden } = id ? contactRules(store, id) : { blocked: [], hidden: new Set<string>() }
  const drafts = id ? draftsFor(store, id) : undefined
  const results = id ? resultsFor(store, id) : undefined
  const collabs = id
    ? inbox(store, id, hidden).map((c) => ({
        ...c,
        ...(drafts!.has(c.id) && { drafts: drafts!.get(c.id) }),
        ...(results!.has(c.id) && { results: results!.get(c.id) }),
      }))
    : []
  const known = new Set([...blocked, ...collabs.map((item) => other(item, id!))])
  const people = listPeople(store).filter((p) => demoEnabled || !p.demo)
  if (site) {
    const checks = checkedIds(store)
    for (const person of people) if (checks.has(person.id)) person.checked = true
  }
  const habits = currentSignals(store)
  for (const person of people) if (habits.has(person.id)) person.signals = habits.get(person.id)
  const me = people.find((p) => p.id === id) ?? null
  const visible = new Set(people.filter((p) => p.published && !hidden.has(p.id)).map((p) => p.id))
  const profiles = people.flatMap((person) => {
    if (visible.has(person.id) || person.id === id) return [person]
    return known.has(person.id) ? [limited(person)] : []
  })
  const connections = projectLinks(store, profiles, id, practice)
  const briefs = listBriefs(store).filter((b) => visible.has(b.ownerId) || b.ownerId === id)
  const eligible = new Set([...visible, ...briefs.map((b) => b.id), ...collabs.map((c) => c.id)])
  const saved = id
    ? store
        .all<{ target: string }>('SELECT target FROM saved WHERE person=? ORDER BY rowid DESC', id)
        .map((row) => row.target)
        .filter((target) => eligible.has(target))
    : []
  const email = id
    ? (store.one<{ email: string | null }>('SELECT email FROM people WHERE id=?', id)?.email ?? null)
    : null
  const trust = site && id ? trustDetails(store, id) : undefined
  const work = site && id ? paymentSummary(store, collabs, id, site.payments) : collabs
  return {
    ...(me && notices(store, { me, collabs: work, briefs, connections, ...trust })),
    ...(site && { site }),
    ...(me && { connections }),
    ...(me?.role === 'brand' && { campaigns: listCampaigns(store, me.id) }),
    ...(site &&
      id && {
        emailVerified: verified(store, id),
        termsAccepted: accepted(store, id, site),
        ...trust,
        payoutLinked: payoutLinked(store, id, site.payments),
      }),
    me,
    email,
    demoEnabled,
    profiles,
    briefs,
    collabs: work,
    saved,
    blocked,
    demoOptions: demoEnabled && !id ? sampleOptions : undefined,
    recoveryReady:
      me && !me.demo ? Boolean(store.one('SELECT 1 FROM recovery WHERE person=?', me.id)) : undefined,
    reviews: reviews(store).filter((r) => visible.has(r.authorId) && visible.has(r.profileId)),
  }
}
