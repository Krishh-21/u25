import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import type { RequestHandler } from 'express'
import { check } from './errors.ts'

export function headers(dev: boolean, secure: boolean) {
  return helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: dev ? ["'self'", "'unsafe-inline'"] : ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: dev ? ["'self'", 'ws://localhost:*', 'ws://127.0.0.1:*'] : ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: secure ? [] : null,
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: secure,
  })
}

export function protect(origin?: string): RequestHandler {
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (!['GET', 'HEAD'].includes(req.method)) {
      const expected = origin ?? req.protocol + '://' + req.get('host')
      const supplied = req.get('Origin')
      const fetchSite = req.get('Sec-Fetch-Site')
      check(
        req.get('X-Featfolk') === '1' &&
          (!supplied || supplied === expected) &&
          (!fetchSite || fetchSite === 'same-origin' || fetchSite === 'none'),
        'Refresh this page to submit the form.',
        403,
        'ORIGIN',
      )
    }
    next()
  }
}

export function limit(max: number, minutes = 1) {
  return rateLimit({
    windowMs: minutes * 60_000,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: {
      success: false,
      error: { code: 'RATE_LIMIT', message: 'Too many requests. Try again in a few minutes.' },
    },
  })
}
