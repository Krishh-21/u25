import { randomUUID } from 'node:crypto'
import { statfsSync, statSync } from 'node:fs'
import type { Express, Request, RequestHandler, Response } from 'express'
import { schemaVersion } from '../db/store.ts'
import type { Store } from '../db/store.ts'
import { expireMail, flushMail, mailStats } from '../people/mail.ts'
import type { Mailer } from '../people/mail.ts'
import { sendAlert } from '../people/alerts.ts'
import type { LaunchSite } from '../../shared/contracts.ts'

export type TrackRequest = (handler: (req: Request, res: Response) => Promise<unknown>) => RequestHandler

/** Socket close can precede provider readback or password hashing. Keep the store open for both. */
export function pendingRequests() {
  const active = new Set<Promise<unknown>>()
  const track: TrackRequest = (handler) => async (req, res) => {
    const task = handler(req, res)
    active.add(task)
    try {
      await task
    } finally {
      active.delete(task)
    }
  }
  const settled = async () => {
    while (active.size) await Promise.allSettled(active)
  }
  return { track, settled }
}

function healthy(store: Store, path: string) {
  try {
    if (path !== ':memory:') {
      if (!statSync(path).isFile()) return false
      const space = statfsSync(path)
      if (space.bavail * space.bsize < 64 * 1024 * 1024) return false
    }
    return (
      store.one<{ user_version: number }>('PRAGMA user_version')?.user_version === schemaVersion &&
      Boolean(store.one('SELECT 1 FROM instance LIMIT 1'))
    )
  } catch {
    return false
  }
}

export function probes(app: Express, store: Store, path: string, origin?: string) {
  let draining = false
  app.use((_req, res, next) => {
    const requestId = randomUUID()
    res.set('X-Request-Id', requestId)
    const started = performance.now()
    if (origin)
      res.once('finish', () => {
        const ms = Math.round(performance.now() - started)
        if (res.statusCode >= 500 || ms >= 2500)
          console.warn(JSON.stringify({ event: 'http', requestId, status: res.statusCode, ms }))
      })
    next()
  })
  app.get('/healthz', (_req, res) => res.set('Cache-Control', 'no-store').json({ ok: true }))
  app.get('/readyz', (_req, res) => {
    const ok = !draining && healthy(store, path)
    res
      .status(ok ? 200 : 503)
      .set('Cache-Control', 'no-store')
      .json({ ok })
  })
  const host = origin ? new URL(origin).host : null
  app.use((req, res, next) => {
    if (draining) return res.status(503).set('Connection', 'close').end()
    if (host && req.get('host')?.toLowerCase() !== host) return res.status(421).end()
    if (host && !req.secure) return res.status(400).end()
    next()
  })
  return () => {
    draining = true
  }
}

/** Start only after the server has bound successfully. Do not leak addresses or server replies. */
export function mailWorker(store: Store, mailer?: Mailer, site?: LaunchSite, origin?: string) {
  let running: Promise<void> | undefined
  let lastCleanup = 0
  let reported = 0
  function tick() {
    if (!mailer || running) return
    running = (async () => {
      if (Date.now() - lastCleanup >= 60_000) {
        expireMail(store)
        store.run('DELETE FROM sessions WHERE expires<=?', Date.now())
        const { failed } = mailStats(store)
        if (failed > reported) console.warn(JSON.stringify({ event: 'mail_failed', count: failed }))
        reported = failed
        lastCleanup = Date.now()
      }
      await flushMail(store, mailer, 1)
      if (site) await sendAlert(store, mailer, site, origin)
    })()
      .catch(() => console.error('Mail worker unavailable.'))
      .finally(() => {
        running = undefined
      })
  }
  const interval = mailer ? setInterval(tick, 1000).unref() : undefined
  tick()
  return async () => {
    clearInterval(interval)
    await running
  }
}
