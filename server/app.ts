import express from 'express'
import { createHmac, randomBytes } from 'node:crypto'
import type { Request, RequestHandler, Response } from 'express'
import { z } from 'zod'
import { openStore } from './db/store.ts'
import { check, handleError, missing, Problem, success } from './errors.ts'
import { headers, limit, protect } from './http.ts'
import { authService } from './people/auth.ts'
import { flushMail } from './people/mail.ts'
import { alertsOn, setAlerts } from './people/alerts.ts'
import { accepted, acceptTerms, bindOwnership, revokeIdentity } from './people/ownership.ts'
import type { Ownership } from './people/ownership.ts'
import type { CheckoutGateway } from './payments/index.ts'
import { cancelCheck, closeMember, requestCheck, support } from './trust/index.ts'
import { invalidateIdentity } from './db/moderation.ts'
import { assertPaymentMode, assertPaymentsClosable, disconnectPayout } from './payments/access.ts'
import { checkoutRoutes } from './launch/checkout.ts'
import { webhook } from './payments/webhook.ts'
import { probes, mailWorker, pendingRequests } from './launch/health.ts'
import { acquire, credentialGuard, guardMember } from './launch/quota.ts'
import type { ProxyMode } from './launch/config.ts'
import { exportAccount } from './people/export.ts'
import { editProfile, oid } from './people/profiles.ts'
import { fetchImage, normalizeImage, putImage, smallImage } from './people/media.ts'
import { block, report, save } from './market/safety.ts'
import { closeBrief, publishBrief } from './market/briefs.ts'
import { decide, propose } from './market/negotiation.ts'
import { markRead } from './market/history.ts'
import { readNotices, setNoticePrefs } from './market/notices.ts'
import { calendarFile } from './market/calendar.ts'
import { createCampaign, deleteCampaign, updateCampaign } from './market/campaigns.ts'
import { addNote, settleNote, shareDraft } from './market/drafts.ts'
import { addResult, forgetFigures, removeResult, saveFigures, videoFor } from './market/results.ts'
import { snapshot } from './market/snapshot.ts'
import { indiaToday } from './terms.ts'
import { seed } from './sample/seed.ts'
import { discovery, sharePage } from './sharing.ts'
import { socialService } from './social/service.ts'
import type { SocialServices } from './social/types.ts'

export type Configuration = {
  database: string
  demo?: boolean
  rateLimit?: boolean
  dev?: boolean
  origin?: string
  launch?: Ownership & { gateway?: CheckoutGateway; social?: SocialServices }
  proxy?: ProxyMode
  /** Local YouTube sign-in without the protected site settings. */
  social?: SocialServices
}

type AuthAction = (req: Request, res: Response) => string | undefined | Promise<string | undefined>
type MemberAction = (id: string, req: Request) => unknown
const pathId = (req: Request) => oid.parse(req.params.id)
const read = z.strictObject({ version: z.number().int().positive() })
const hideOnly = z.strictObject({ published: z.literal(false) })

export function createApp(options: Configuration) {
  const launch = options.launch
  const demo = options.demo ?? false
  const secure = Boolean(options.origin?.startsWith('https://'))
  if (demo && options.origin) throw new Error('A public origin cannot use demo accounts.')
  if (launch && (demo || options.dev || (!secure && !launch.site.rehearsal))) {
    throw new Error('Production accounts require a secure, non-demo site.')
  }
  if (launch?.site.rehearsal && launch.social) throw new Error('Practice cannot use live connections.')
  if (launch && (launch.gateway?.mode ?? 'off') !== launch.site.payments) {
    throw new Error('Payment configuration does not match the selected mode.')
  }
  const store = openStore(options.database, demo)
  let social: ReturnType<typeof socialService>
  try {
    social = socialService(store, demo || !!launch?.site.rehearsal, launch?.social ?? options.social)
    if (launch) assertPaymentMode(store, launch.site.payments)
    bindOwnership(store, launch, options.origin)
    if (demo) seed(store)
  } catch (error) {
    store.close()
    throw error
  }
  const auth = authService(store, { secure, demo, launch })
  const app = express()
  const router = express.Router()
  const withImageCapacity = acquire(2)
  if (secure) {
    app.set(
      'trust proxy',
      (address: string, hop: number) =>
        hop === 0 &&
        (options.proxy === 'render' ||
          options.proxy === 'container' ||
          ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)),
    )
  }
  app.disable('x-powered-by')
  app.disable('etag')
  app.use(headers(options.dev ?? false, secure))
  const drain = probes(app, store, options.database, launch ? options.origin : undefined)
  const { track, settled } = pendingRequests()
  const gateway = launch?.gateway
  if (gateway) {
    app.post(
      '/api/v1/webhooks/razorpay',
      limit(360),
      express.raw({ type: 'application/json', limit: '128kb', inflate: false }),
      track(async (req, res) => {
        res.set('Cache-Control', 'no-store')
        await webhook(
          store,
          gateway,
          req.body,
          req.get('X-Razorpay-Signature') ?? '',
          req.get('X-Razorpay-Event-Id') ?? '',
        )
        res.json({ ok: true })
      }),
    )
  }
  social.callbacks(app, options.origin)
  app.use('/api', protect(options.origin))
  if (options.rateLimit !== false) {
    router.use(limit(360))
    router.use(
      [
        '/auth/register',
        '/auth/login',
        '/auth/demo',
        '/auth/password',
        '/auth/recovery-code',
        '/auth/recover',
        '/auth/email-code',
        '/auth/reset-email',
        '/me/close',
        '/me/export',
      ],
      limit(30, 5),
    )
    router.post(['/auth/recover', '/auth/reset-email'], limit(8, 10))
    router.post('/auth/email-code', limit(12, 10))
    router.post(['/me/check', '/me/support'], limit(10, 10))
    router.post(['/me/social/login', '/me/social/dm'], limit(36, 10))
    router.post('/me/social/verify', limit(60, 5))
    router.post('/media', limit(25, 5))
    router.post('/reports', limit(10, 10))
    router.post('/collabs', limit(30, 5))
  }

  // An optional consistency check for the web client. Authorization always comes from the session.
  router.use((req, _res, next) => {
    const actor = req.get('X-Featfolk-Actor')
    if (actor !== undefined && !['GET', 'HEAD'].includes(req.method)) {
      check(
        actor === (auth.current(req) ?? 'guest'),
        'The signed-in account changed. Check the current account and try again.',
        409,
        'ACCOUNT_CHANGED',
      )
    }
    next()
  })

  const view = (id?: string) => {
    const state = snapshot(store, id, demo, launch?.site, social.practising(id))
    // Only a site that can send mail offers it.
    if (launch && id && state.noticePrefs) state.noticePrefs.email = alertsOn(store, id)
    return { ...state, social: social.options(id) }
  }
  const answer = (res: Response, id?: string, status = 200) => success(res, view(id), status)
  const session = (fn: AuthAction, status = 200): RequestHandler =>
    track(async (req, res) => {
      answer(res, await fn(req, res), status)
    })
  const member = (req: Request) => {
    const id = auth.requireId(req)
    check(
      !launch || accepted(store, id, launch.site),
      'Review and accept the current terms to continue.',
      403,
      'TERMS_REQUIRED',
    )
    return id
  }
  const write =
    (fn: MemberAction, status = 200, authorize = member): RequestHandler =>
    (req, res) => {
      const me = store.transaction(() => {
        const id = authorize(req)
        fn(id, req)
        return id
      })
      answer(res, me, status)
    }
  const pollKey = randomBytes(32)
  router.get('/state', (req, res) => {
    social.expire()
    const id = auth.current(req)
    const tag =
      '"' +
      createHmac('sha256', pollKey)
        .update(JSON.stringify([store.revision(), indiaToday(), id, id ? req.headers.cookie : undefined]))
        .digest('base64url') +
      '"'
    res.vary('Cookie').set('ETag', tag)
    if (req.get('If-None-Match') === tag) return res.status(304).end()
    answer(res, id)
  })
  router.get('/collabs/:id/deadline.ics', (req, res) => {
    const file = calendarFile(store, member(req), pathId(req))
    res.attachment('featfolk-deadline.ics').type('text/calendar').send(file)
  })
  router.get(
    '/media/:id',
    track(async (req, res) => {
      const image = fetchImage(store, pathId(req), auth.current(req))
      res.type('webp').send(req.query.size === 'small' ? await smallImage(pathId(req), image) : image)
    }),
  )
  router.post(
    '/media',
    (req, _res, next) => {
      const id = member(req)
      if (launch) guardMember(store, id, 'upload')
      next()
    },
    express.raw({ type: 'image/*', limit: '5mb', inflate: false }),
    track(async (req, res) => {
      const me = member(req)
      const image = await withImageCapacity(() => normalizeImage(req))
      const result = store.transaction(() => {
        check(member(req) === me, 'Sign in again.', 401, 'AUTH')
        return putImage(store, me, image)
      })
      success(res, result, 201)
    }),
  )

  router.use(express.json({ limit: '48kb', inflate: false }))
  social.register({ router, key: auth.key, member, signedIn: auth.requireId, answer, track })
  if (launch) {
    router.post(
      ['/auth/login', '/auth/register', '/auth/reset-email', '/auth/recover'],
      credentialGuard(store, launch.mail),
    )
  }
  if (launch?.gateway) {
    checkoutRoutes(router, store, launch.gateway, member, answer, track)
    // A browser redirect has no authority to update a payment. Discard all parameters.
    router.get('/payments/return/:reference', (req, res) => {
      const payer = auth.current(req)
      const item = payer
        ? store.one<{ collab: string }>(
            'SELECT collab FROM payments WHERE reference=? AND payer=? AND mode=?',
            req.params.reference,
            payer,
            launch.site.payments,
          )
        : undefined
      res.redirect(303, item ? '/inbox/' + encodeURIComponent(item.collab) : '/inbox')
    })
  }
  router.post('/auth/email-code', (req, res) => {
    missing(launch, 'Email verification')
    success(res, auth.requestCode(req), 202)
  })
  router.post(
    '/auth/reset-email',
    track(async (req, res) => success(res, await auth.resetEmail(req, res))),
  )
  router.post('/auth/register', session(auth.register, 201))
  router.post('/auth/login', session(auth.signIn))
  router.post('/auth/demo', session(auth.sample))
  router.post('/auth/logout', session(auth.logout))
  router.put('/auth/password', session(auth.changePassword))
  router.post(
    '/auth/recovery-code',
    track(async (req, res) => success(res, await auth.issueRecovery(req))),
  )
  router.post(
    '/auth/recover',
    track(async (req, res) => success(res, await auth.recover(req))),
  )
  router.post(
    '/me/export',
    track(async (req, res) => {
      success(res, await auth.confirmed(req, (id) => exportAccount(store, id, demo, launch?.site)))
    }),
  )
  if (launch) {
    router.post('/me/terms', (req, res) => {
      const id = auth.requireId(req)
      store.transaction(() => acceptTerms(store, id, launch.site, req.body))
      answer(res, id)
    })
    router.post(
      '/me/check',
      write((id, req) => requestCheck(store, id, req.body), 201),
    )
    router.delete(
      '/me/check',
      write((id) => cancelCheck(store, id)),
    )
    router.post(
      '/me/support',
      write((id, req) => support(store, id, req.body), 201, auth.requireId),
    )
    router.post(
      '/me/close',
      track(async (req, res) => {
        const closed = await auth.confirmed(req, (id) => {
          assertPaymentsClosable(store, id)
          disconnectPayout(store, id)
          revokeIdentity(store, id)
          closeMember(store, id)
          return id
        })
        auth.logout(req, res)
        await social.closed(closed)
        answer(res)
      }),
    )
  }
  router.patch(
    '/me/onboarding',
    write((id, req) => {
      if (editProfile(store, id, req.body, 'onboarding')) invalidateIdentity(store, id)
    }),
  )
  router.patch(
    '/me',
    write(
      (id, req) => {
        if (editProfile(store, id, req.body)) invalidateIdentity(store, id)
      },
      200,
      (req) => (hideOnly.safeParse(req.body).success ? auth.requireId(req) : member(req)),
    ),
  )
  router.put(
    '/saved/:id',
    write((id, req) => save(store, id, pathId(req), true)),
  )
  router.delete(
    '/saved/:id',
    write((id, req) => save(store, id, pathId(req), false)),
  )
  router.post(
    '/briefs',
    write((id, req) => {
      if (launch) guardMember(store, id, 'brief')
      publishBrief(store, id, req.body)
    }, 201),
  )
  router.post(
    '/briefs/:id/close',
    write((id, req) => closeBrief(store, id, pathId(req))),
  )
  router.post(
    '/collabs',
    write((id, req) => {
      if (launch)
        guardMember(store, id, 'proposal', req.body?.briefId ? undefined : oid.parse(req.body?.recipientId))
      propose(store, id, req.body)
    }, 201),
  )
  router.post(
    '/collabs/:id/events',
    write((id, req) => {
      if (launch && req.body?.action === 'message') guardMember(store, id, 'message')
      decide(store, id, pathId(req), req.body)
    }),
  )
  router.post(
    '/collabs/:id/drafts',
    write((id, req) => {
      if (launch) guardMember(store, id, 'message')
      shareDraft(store, id, pathId(req), req.body)
    }, 201),
  )
  router.post(
    '/drafts/:id/notes',
    write((id, req) => {
      if (launch) guardMember(store, id, 'message')
      addNote(store, id, pathId(req), req.body)
    }, 201),
  )
  router.put(
    '/notes/:id',
    write((id, req) => settleNote(store, id, pathId(req), req.body)),
  )
  router.post(
    '/collabs/:id/results',
    write((id, req) => addResult(store, id, pathId(req), req.body), 201),
  )
  router.delete(
    '/results/:id',
    write((id, req) => removeResult(store, id, pathId(req))),
  )
  router.post(
    '/results/:id/check',
    track(async (req, res) => {
      const me = member(req)
      const id = pathId(req)
      const video = videoFor(store, me, id)
      const figures = await social.figures(me, video)
      store.transaction(() => {
        check(member(req) === me, 'Sign in again.', 401, 'AUTH')
        check(videoFor(store, me, id) === video, 'This post changed. Try again.', 409, 'CONFLICT')
        saveFigures(store, me, id, figures)
        // The channel may have been disconnected while YouTube answered.
        forgetFigures(store)
      })
      answer(res, me)
    }),
  )
  router.post(
    '/campaigns',
    write((id, req) => createCampaign(store, id, req.body), 201),
  )
  router.put(
    '/campaigns/:id',
    write((id, req) => updateCampaign(store, id, pathId(req), req.body)),
  )
  router.delete(
    '/campaigns/:id',
    write((id, req) => deleteCampaign(store, id, pathId(req))),
  )
  router.put(
    '/collabs/:id/read',
    write((id, req) => markRead(store, id, pathId(req), read.parse(req.body).version)),
  )
  router.post(
    '/me/notices/read',
    write((id, req) => readNotices(store, id, req.body)),
  )
  router.put(
    '/me/notices',
    write((id, req) => {
      const { email, ...shown } = req.body ?? {}
      if (email !== undefined) {
        missing(launch, 'Email')
        setAlerts(store, id, z.boolean().parse(email))
      }
      setNoticePrefs(store, id, shown)
    }),
  )
  router.put(
    '/blocks/:id',
    write((id, req) => block(store, id, pathId(req), true)),
  )
  router.delete(
    '/blocks/:id',
    write((id, req) => block(store, id, pathId(req), false)),
  )
  router.post('/reports', (req, res) => {
    const id = member(req)
    const reference = store.transaction(() => {
      if (launch) guardMember(store, id, 'report')
      return report(store, id, req.body)
    })
    success(res, { ...view(id), reportReference: reference }, 201)
  })
  app.use('/api/v1', router)
  app.use('/api', () => {
    throw new Problem(404, 'NOT_FOUND', 'Unknown API route.')
  })
  app.use('/api', handleError)
  const publicOrigin =
    launch && !launch.site.rehearsal && launch.site.payments !== 'test' ? options.origin : undefined
  discovery(app, store, publicOrigin)
  const page = (html: string, path: string, local: string) =>
    sharePage(store, html, path, options.origin ?? local, !publicOrigin, demo)
  const flush = async () => {
    if (launch) await flushMail(store, launch.mail)
  }
  return {
    app,
    close: store.close,
    page,
    flush,
    drain,
    settled,
    worker: () => {
      const stopSocial = social.worker()
      const stopMail = mailWorker(store, launch?.mail, launch?.site, options.origin)
      return async () => {
        await Promise.all([stopSocial(), stopMail()])
      }
    },
  }
}
