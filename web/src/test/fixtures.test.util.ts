import type { Brief, Collab, LaunchSite, Profile, Snapshot, Terms } from '../../../shared/contracts.ts'

export const terms: Terms = {
  mode: 'mixed', currency: 'INR', fee: 8000, perk: 'Tasting for two', payment: 'Within 7 days of approval',
  work: 'One 30 second vertical video', rights: 'Organic reposts for 30 days', credit: 'Tag @mira',
  due: '2035-05-01', revisions: 1, posting: true,
}
/** Invented for tests only. The real name and address always come from the service. */
export const site: LaunchSite = {
  operator: 'Example Operator', supportEmail: 'help@operator.example', policyVersion: '2026-12', payments: 'live',
}
/** A signed-in member of a released site, with nothing outstanding. */
export const released = (over: Partial<Snapshot> = {}): Partial<Snapshot> =>
  ({ site, demoEnabled: false, emailVerified: true, termsAccepted: true, cases: [], ...over })
export const gift: Terms = {
  mode: 'gift', currency: 'INR', fee: 0, perk: 'Two night stay', payment: '', work: '', rights: '', credit: '',
  due: '2035-05-01', revisions: 0, posting: false,
}

export function person(id: string, over: Partial<Profile> = {}): Profile {
  const name = over.name ?? id[0].toUpperCase() + id.slice(1) + ' Rao'
  return {
    id, handle: id, name, role: 'creator', demo: true, completed: 0, headline: `${name} makes things`,
    city: 'Mumbai', country: 'India', remote: false, bio: `${name} bio`, avatar: `/media/${id}.webp`,
    categories: ['Fashion'], languages: ['Hindi', 'English'], formats: ['Reels'],
    accepts: ['paid', 'perks', 'mixed', 'unpaid', 'gift'], available: true, published: true,
    links: ['https://example.test/' + id],
    portfolio: [
      { title: 'Rooftop story', image: '/media/skate.webp', url: 'https://example.test/film', role: 'Styling' },
      { title: 'Blue flowers', image: '/media/tote.webp', url: '', role: '' },
    ],
    startingFee: 5000, currency: 'INR', ...over,
  }
}

/** A creator with one craft and their own photos, named "<id> 1", "<id> 2" and so on. */
export const maker = (id: string, craft: string, pieces = 1) => person(id, {
  categories: craft ? [craft] : [],
  portfolio: Array.from({ length: pieces }, (_, i) => ({ title: `${id} ${i + 1}`, image: `/media/${id}${i}.webp`, url: '', role: 'Direction' })),
})

export const tara = person('tara')
export const mira = person('mira', { city: 'Goa', categories: ['Beauty'], languages: ['Konkani'], remote: true, startingFee: 0 })
export const kabir = person('kabir', { city: 'Pune', categories: ['Film'], accepts: ['paid'], available: false })
export const cafe = person('cafe', { name: 'Loop Cafe', role: 'brand', avatar: '', categories: ['Food'], portfolio: [], city: 'Bengaluru' })

export function brief(id: string, over: Partial<Brief> = {}): Brief {
  return {
    id, ownerId: 'cafe', createdAt: '2026-12-01T10:00:00.000Z', open: true, applicants: 0,
    title: 'Summer menu film', description: 'Come and film our summer menu.', category: 'Food', location: 'Bengaluru',
    remote: false, languages: ['Kannada'], image: '/media/citrus.webp', deadline: '2035-04-01', terms, ...over,
  }
}

export function collab(id: string, over: Partial<Collab> = {}): Collab {
  const senderId = over.senderId ?? 'mira'
  return {
    id, senderId, recipientId: 'cafe', proposerId: senderId, makerId: 'mira', briefId: null, title: 'Tasting film',
    terms, stage: 'pending', version: 1, cashReceived: false, perkReceived: false, revisionsUsed: 0, cancelBy: null,
    history: [{ action: 'propose', actorId: senderId, at: '2026-12-10T10:00:00.000Z', text: 'Hello from the first note', terms: over.terms ?? terms }],
    updatedAt: '2026-12-10T10:00:00.000Z', unread: false, blocked: false, ...over,
  }
}

export function snapshot(over: Partial<Snapshot> = {}): Snapshot {
  const me = over.me ?? null
  const profiles = over.profiles ?? [tara, mira, kabir, cafe]
  return {
    me, email: me ? `${me.id}@example.test` : null, demoEnabled: true, briefs: [brief('b1')], collabs: [], saved: [],
    blocked: [], reviews: [], ...over,
    profiles: me ? [me, ...profiles.filter(p => p.id !== me.id)] : profiles,
  }
}
