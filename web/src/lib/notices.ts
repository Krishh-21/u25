import type { Notice, Snapshot } from '../../../shared/contracts.ts'
import { first } from './format.ts'

type Known = Pick<Snapshot, 'me' | 'profiles' | 'briefs' | 'collabs'>
export type NoticeView = { text: string, about: string, to: string }

const did: Partial<Record<NonNullable<Notice['action']>, string>> = {
  counter: 'sent new terms', accept: 'accepted your terms', decline: 'declined your offer', withdraw: 'withdrew their offer',
  submit: 'shared the work', revise: 'asked for changes', complete: 'approved your work', 'cash-received': 'confirmed your payment arrived',
  'perk-received': 'confirmed it arrived', 'cancel-request': 'asked to cancel', 'cancel-accept': 'agreed to cancel',
  'cancel-reject': 'wants to keep going', review: 'left you a review',
}

/** One plain sentence, what it’s about, and where to deal with it. */
export function describe(n: Notice, { me, profiles, briefs, collabs }: Known): NoticeView {
  const p = profiles.find(x => x.id === n.actorId)
  const who = !p ? 'A member' : p.role === 'brand' ? p.name : first(p.name)
  const c = collabs.find(x => x.id === n.collabId)
  const brief = briefs.find(b => b.id === n.briefId)
  const project = { about: c?.title ?? 'A project', to: c ? `/inbox/${c.id}` : '/inbox' }
  switch (n.kind) {
    case 'project': {
      if (n.action === 'message') return { ...project, text: (n.count ?? 1) > 1 ? `${who} sent you ${n.count} messages` : `${who} sent you a message` }
      if (n.action === 'propose') return { ...project, text: c?.briefId && c.recipientId === me?.id ? `${who} applied to your call` : `${who} sent you an offer` }
      if (n.action === 'review' && c?.history.some(h => h.sealed)) return { ...project, text: `${who} wrote a review. Write yours to read it` }
      return { ...project, text: `${who} ${(n.action && did[n.action]) ?? 'updated a project'}` }
    }
    case 'draft': return { ...project, text: `${who} shared a draft` }
    case 'feedback': return { ...project, text: (n.count ?? 1) > 1 ? `${who} left ${n.count} notes on a draft` : `${who} left a note on a draft` }
    case 'result': return { ...project, text: `${who} added results` }
    case 'due': {
      const what = c?.terms.mode === 'gift' ? 'A gift you’re sending' : 'Your work'
      const when = n.inDays === 0 ? 'is due today' : n.inDays === 1 ? 'is due tomorrow' : (n.inDays ?? 0) < 0 ? 'is past its due date' : `is due in ${n.inDays} days`
      return { ...project, text: `${what} ${when}` }
    }
    case 'call': return { text: `${who} posted a call in your craft`, about: brief?.title ?? 'A casting call', to: brief ? `/briefs/${brief.id}` : '/briefs' }
    case 'payment': return {
      ...project,
      text: n.payment === 'settled' ? 'A payment has settled' : n.payment === 'disputed' ? 'A payment is being disputed' : n.payment === 'refunded' ? 'A payment was refunded' : 'Part of a payment was refunded',
    }
    case 'closed': return { ...project, text: 'Support closed a project after reviewing it' }
    case 'link': return { text: `Your ${n.provider === 'youtube' ? 'YouTube' : 'Instagram'} connection runs out soon`, about: 'Connect it again to keep it on your profile', to: '/connect' }
    case 'check': return { text: 'Your profile check has an answer', about: 'See it in Settings', to: '/settings' }
    case 'support': return { text: 'Support answered your request', about: 'Read the answer', to: '/support' }
  }
}
