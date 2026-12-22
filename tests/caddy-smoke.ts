import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:https'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { start, settings } from '../server/runtime.ts'
import { certificate } from './local-tls.ts'
import { mailHarness, productionInputs, secret } from './launch-fixture.ts'

async function freePort() {
  const listener = createServer()
  listener.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  assert(address && typeof address !== 'string')
  await new Promise<void>((done) => listener.close(() => done()))
  return address.port
}
const work = mkdtempDisposableSync(join(tmpdir(), 'featfolk-caddy-'))
let instance: Awaited<ReturnType<typeof start>> | undefined
let proxy: ChildProcess | undefined
try {
  const port = await freePort()
  const host = 'site.example.test:' + port
  const origin = 'https://' + host
  const { cert } = certificate(work.path)
  const env = productionInputs(join(work.path, 'store.sqlite'))
  const runtime = settings({ ...env, PUBLIC_ORIGIN: origin, FEATFOLK_INITIALIZE: '1' }, [])
  const {
    launch: { mail },
    messages,
  } = mailHarness()
  runtime.launch!.mail = mail
  instance = await start({ ...runtime, port: 0 })
  const backend = instance.server.address()
  assert(backend && typeof backend !== 'string')
  // No automatic certificates, admin endpoint, public listeners, trust-store or user configuration changes.
  // Keep the deployment proxy directives intact. Only select a test certificate and two random ports.
  const original = readFileSync(resolve('deploy/Caddyfile'), 'utf8')
  const config =
    '{\n  admin off\n  auto_https off\n  persist_config off\n}\n' +
    original
      .replace('{$FEATFOLK_HOST} {', 'https://{$FEATFOLK_HOST} {\n bind 127.0.0.1\n tls local.crt local.key')
      .replace('127.0.0.1:4173', '127.0.0.1:' + backend.port)
  writeFileSync(join(work.path, 'Caddyfile'), config)
  const executable = process.env.FEATFOLK_CADDY ? resolve(process.env.FEATFOLK_CADDY) : 'caddy'
  const environment = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    FEATFOLK_HOST: host,
    HOME: work.path,
    APPDATA: work.path,
    XDG_DATA_HOME: work.path,
    XDG_CONFIG_HOME: work.path,
    LOCALAPPDATA: work.path,
  }
  proxy = spawn(executable, ['run', '--config', 'Caddyfile', '--adapter', 'caddyfile'], {
    cwd: work.path,
    windowsHide: true,
    env: environment,
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  const running = proxy
  await new Promise<void>((ready, fail) => {
    const timeout = setTimeout(() => fail(new Error('Caddy startup timed out.')), 15000)
    running.once('error', (err) => {
      clearTimeout(timeout)
      fail(err)
    })
    running.once('exit', (code) => {
      clearTimeout(timeout)
      fail(new Error('Caddy stopped with code ' + code))
    })
    let received = ''
    running.stderr!.on('data', (chunk) => {
      received += (chunk as Buffer).toString()
      if (received.includes('serving initial configuration')) {
        clearTimeout(timeout)
        ready()
      }
    })
  })
  const call = (path: string, body?: object, cookie = '') =>
    new Promise<{ status: number; text: string; session?: string; hsts?: string }>((done, fail) => {
      const req = request(
        {
          hostname: '127.0.0.1',
          port,
          servername: 'site.example.test',
          ca: readFileSync(cert),
          path,
          method: body ? 'POST' : 'GET',
          agent: false,
          headers: {
            Host: host,
            Origin: origin,
            Cookie: cookie,
            'X-Featfolk': '1',
            'X-Forwarded-Proto': 'http',
            'X-Forwarded-For': '192.0.2.51',
            'Content-Type': 'application/json',
          },
        },
        (res) => {
          let text = ''
          res.setEncoding('utf8')
          res.on('data', (chunk) => {
            text += chunk
          })
          res.on('error', fail)
          res.on('end', () =>
            done({
              status: res.statusCode!,
              text,
              session: res.headers['set-cookie']?.[0],
              hsts: res.headers['strict-transport-security'],
            }),
          )
        },
      )
      req.setTimeout(8_000, () => req.destroy(new Error('Proxy timeout.')))
      req.on('error', fail)
      req.end(body ? JSON.stringify(body) : undefined)
    })
  const state = await call('/api/v1/state')
  assert.equal(state.status, 200)
  assert(state.hsts)
  assert.equal((await call('/privacy')).status, 200)
  const login = { email: 'proxy@example.test', role: 'brand' }
  assert.equal((await call('/api/v1/auth/email-code', { ...login, purpose: 'signup' })).status, 202)
  await instance.flush()
  const joined = await call('/api/v1/auth/register', {
    ...login,
    name: 'Proxy rehearsal',
    adult: true,
    policyVersion: runtime.launch!.site.policyVersion,
    password: secret(),
    emailCode: messages[0]?.code,
  })
  assert.equal(joined.status, 201)
  assert(joined.session && joined.session.includes('Secure'))
  const member = await call('/api/v1/state', undefined, joined.session.split(';')[0])
  assert.equal(JSON.parse(member.text).data.me.role, 'brand')
  console.log('Caddy TLS, hostname, secure session, proxy headers and private signup passed on loopback.')
} finally {
  if (proxy?.pid && proxy.exitCode === null && proxy.signalCode === null) {
    const stopped = once(proxy, 'exit')
    proxy.kill('SIGTERM')
    await stopped
  }
  await instance?.stop()
  work.remove()
}
