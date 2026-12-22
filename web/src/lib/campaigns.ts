import type { Campaign, Collab } from '../../../shared/contracts.ts'
import { hasCash } from './format.ts'

const minor = (fee: number) => Math.round(fee * 100)
const agreed = (c: Collab) => ['active', 'submitted', 'completed'].includes(c.stage) && !c.closedByOperator

/** Everything a campaign covers: projects added by hand, and any that came in through its briefs. */
export const projectsIn = (campaign: Campaign, collabs: Collab[]) =>
  collabs.filter(c => campaign.collabIds.includes(c.id) || (!!c.briefId && campaign.briefIds.includes(c.briefId)))

export function progress(campaign: Campaign, collabs: Collab[]) {
  const all = projectsIn(campaign, collabs)
  const live = all.filter(agreed)
  const cash = live.filter(c => hasCash(c.terms.mode))
  const counted = cash.filter(c => c.terms.currency === campaign.currency)
  const sum = (list: Collab[]) => list.reduce((total, c) => total + minor(c.terms.fee), 0) / 100
  const committed = sum(counted)
  const posts = live.flatMap(c => c.results ?? [])
  const add = (key: 'views' | 'likes' | 'comments') => posts.reduce((total, r) => total + (r[key] ?? 0), 0)
  return {
    all,
    live: live.length,
    done: live.filter(c => c.stage === 'completed').length,
    pending: all.filter(c => c.stage === 'pending').length,
    committed,
    confirmed: sum(counted.filter(c => c.cashReceived)),
    left: (minor(campaign.budget) - minor(committed)) / 100,
    /** Fees in another currency are never converted, only pointed out. */
    otherCurrency: cash.length - counted.length,
    next: live.filter(c => c.stage === 'active').map(c => c.terms.due).sort().at(0),
    posts: posts.length, views: add('views'), likes: add('likes'), comments: add('comments'),
  }
}
