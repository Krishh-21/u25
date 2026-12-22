import type { RequestHandler } from 'express'
import type { Store } from '../db/store.ts'
import type { Mailer } from '../people/mail.ts'
import { emailAddress, limitKey, takeSlot } from '../people/mail.ts'
import { check } from '../errors.ts'

const hour = 3_600_000
const day = 24 * hour
const limits = { brief: 10, proposal: 60, report: 20, upload: 60, message: 300 }
type Activity = keyof typeof limits
function quota(store: Store, key: string, count: number, ms = day) {
  check(takeSlot(store, key, count, ms), 'Please wait before trying this again.', 429, 'RATE_LIMIT')
}

export function guardMember(store: Store, actor: string, kind: Activity, recipient?: string) {
  if (kind === 'proposal' && recipient) quota(store, 'pair:' + actor + ':' + recipient, 4)
  quota(store, kind + ':' + actor, limits[kind], kind === 'message' || kind === 'upload' ? hour : day)
}

/** Deliberately the same response and cost cap for new and known addresses. */
export function credentialGuard(store: Store, service: Mailer): RequestHandler {
  return (req, _res, next) => {
    const email = emailAddress.safeParse(req.body?.email)
    if (email.success) {
      const purpose = req.path.toLowerCase().replace(/\/$/, '')
      const key = limitKey(service, 'account-attempt:' + purpose, email.data)
      quota(store, key, 15, 15 * 60_000)
    }
    next()
  }
}

export function acquire(max: number) {
  let active = 0
  return async <T>(work: () => Promise<T>) => {
    check(active < max, 'The service is busy. Please try again shortly.', 503, 'BUSY')
    active++
    try {
      return await work()
    } finally {
      active--
    }
  }
}
