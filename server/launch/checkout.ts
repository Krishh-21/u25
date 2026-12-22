import { z } from 'zod'
import type { Request, Response, Router } from 'express'
import type { Store } from '../db/store.ts'
import type { CheckoutGateway } from '../payments/types.ts'
import { checkout, refreshPayment } from '../payments/checkout.ts'
import { check, success } from '../errors.ts'
import { oid } from '../people/profiles.ts'
import { takeSlot } from '../people/mail.ts'
import type { TrackRequest } from './health.ts'

const versionInput = z.strictObject({ version: z.number().int().positive() })
type Member = (req: Request) => string

export function checkoutRoutes(
  router: Router,
  store: Store,
  gateway: CheckoutGateway,
  member: Member,
  answer: (res: Response, id: string) => void,
  track: TrackRequest,
) {
  function session(req: Request) {
    const id = member(req)
    check(
      takeSlot(store, 'checkout:' + id, 15, 60_000),
      'Please wait a minute before checking again.',
      429,
      'RATE_LIMIT',
    )
    return { id, validate: () => check(member(req) === id, 'Sign in again.', 401, 'AUTH') }
  }

  router.post(
    '/collabs/:id/checkout',
    track(async (req, res) => {
      const { id, validate } = session(req)
      const { version } = versionInput.parse(req.body)
      const result = await checkout(store, gateway, id, oid.parse(req.params.id), version, validate)
      validate()
      success(res, result)
    }),
  )
  router.post(
    '/collabs/:id/payment/refresh',
    track(async (req, res) => {
      const { id, validate } = session(req)
      await refreshPayment(store, gateway, id, oid.parse(req.params.id))
      validate()
      answer(res, id)
    }),
  )
}
