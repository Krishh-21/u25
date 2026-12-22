import express from 'express'
import type { ViteDevServer } from 'vite'
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { resolve, isAbsolute, extname } from 'node:path'
import { createApp } from './app.ts'
import { handleError } from './errors.ts'

import { launchConfig, privatePath, projectRoot, proxyMode, siteOrigin, toggle } from './launch/config.ts'
import { prepareStorage } from './db/preflight.ts'
import { localSocial } from './social/config.ts'
import type { Configuration } from './app.ts'

export type Runtime = Configuration & {
  root: string
  host: string
  port: number
  demo: boolean
  dev: boolean
  initialize?: boolean
}

export function settings(env: NodeJS.ProcessEnv, args: string[], root = projectRoot): Runtime {
  const production = env.NODE_ENV === 'production'
  const dev = args.includes('--dev')
  const demo = env.FEATFOLK_DEMO === undefined ? !production : toggle(env, 'FEATFOLK_DEMO')
  const port = Number(env.PORT ?? 4173)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set PORT to a valid port.')
  if (production && (dev || demo)) throw new Error('Development features are disabled in production.')
  if (
    !production &&
    (env.PUBLIC_ORIGIN || env.FEATFOLK_PROXY || env.FEATFOLK_PAYMENTS || env.FEATFOLK_INITIALIZE)
  ) {
    throw new Error('Use NODE_ENV=production for public site settings.')
  }
  const social = production ? undefined : localSocial(env, port)
  const origin = production ? siteOrigin(env.PUBLIC_ORIGIN) : undefined
  const proxy = production ? proxyMode(env) : 'loopback'
  const host = proxy === 'loopback' ? '127.0.0.1' : '0.0.0.0'
  const file = env.FEATFOLK_DB
  if (production && (!file || !isAbsolute(file)))
    throw new Error('Set FEATFOLK_DB to an absolute path on a private persistent disk.')
  const database = privatePath(
    root,
    resolve(root, file ?? (demo ? 'data/local-demo.sqlite' : 'data/members.sqlite')),
  )
  const launch = production ? launchConfig(env) : undefined
  const initialize = production && toggle(env, 'FEATFOLK_INITIALIZE')
  return { host, root, port, dev, demo, database, origin, proxy, launch, initialize, social }
}

function staticSite(
  app: express.Express,
  dir: string,
  page: ReturnType<typeof createApp>['page'],
  live: boolean,
) {
  const html = readFileSync(resolve(dir, 'index.html'), 'utf8')
  app.use('/assets', express.static(resolve(dir, 'assets'), { immutable: true, maxAge: '1y' }))
  app.use(express.static(dir, { index: false, redirect: false }))
  app.use((req, res) => {
    // A leading dot alone is not an extension. Keep hidden-file requests out of the SPA fallback.
    const hidden = /\/(?:\.|%2e)/i.test(req.path)
    if (!['GET', 'HEAD'].includes(req.method) || hidden || extname(req.path) || !req.accepts('html')) {
      res.status(404).type('text').send('Not found')
      return
    }
    // Google returns to localhost. The session cookie must already belong to that name.
    if (live && req.hostname === '127.0.0.1')
      return res.redirect(302, 'http://localhost:' + req.socket.localPort + req.originalUrl)
    const local = 'http://127.0.0.1:' + req.socket.localPort
    res
      .set('Cache-Control', 'no-store')
      .type('html')
      .send(page(html, req.path, local))
  })
}

export async function start(config: Runtime) {
  const dir = resolve(config.root, 'dist')
  if (!config.dev && !existsSync(resolve(dir, 'index.html')))
    throw new Error('Run npm run build before npm start.')
  await prepareStorage(config)
  const { app, close, page, flush, drain, worker, settled } = createApp(config)
  const server = createServer(
    { headersTimeout: 10000, requestTimeout: 30000, keepAliveTimeout: 5000, maxHeaderSize: 16384 },
    app,
  )
  server.maxRequestsPerSocket = 500
  let bundler: ViteDevServer | undefined
  try {
    if (config.dev) {
      const { createServer: vite } = await import('vite')
      bundler = await vite({
        configFile: resolve(config.root, 'vite.config.ts'),
        server: { middlewareMode: true, ws: { server } },
        appType: 'spa',
      })
      app.use(bundler.middlewares)
    } else staticSite(app, dir, page, !!config.social)
    app.use(handleError)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(config.port, config.host, () => {
        server.off('error', reject)
        resolve()
      })
    })
  } catch (error) {
    await bundler?.close()
    close()
    throw error
  }
  const stopWorker = worker()
  async function shutDown() {
    drain()
    const workerStopped = stopWorker()
    const timeout = setTimeout(() => server.closeAllConnections(), 15_000).unref()
    try {
      await bundler?.close()
      await Promise.all([workerStopped, new Promise<void>((done) => server.close(() => done()))])
      await settled()
    } finally {
      clearTimeout(timeout)
      close()
    }
  }
  let stopping: Promise<void> | undefined
  const stop = () => (stopping ??= shutDown())
  return { server, stop, flush, drain }
}
