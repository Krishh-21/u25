import assert from 'node:assert/strict'
import { request } from 'node:http'
import type { IncomingHttpHeaders } from 'node:http'
import { mkdtempDisposableSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { settings, start } from '../server/runtime.ts'
import type { Runtime } from '../server/runtime.ts'
import type { Snapshot } from '../shared/contracts.ts'
import { runOperation } from '../server/db/commands.ts'
import { mailHarness, productionInputs, secret } from './launch-fixture.ts'

// No test runner or provider account is needed after npm ci --omit=dev.
// Keep the only socket on loopback, even if the operator has a host and credentials in their environment.
function loopback(port: number, site?: string) {
  const headers = site
    ? {
        Host: new URL(site).host,
        Origin: site,
        'X-Forwarded-For': '192.0.2.33',
        'X-Forwarded-Proto': 'https',
      }
    : {}
  return (path: string, cookie = '', body?: object) =>
    new Promise<{ status: number; headers: IncomingHttpHeaders; text: string }>((resolve, reject) => {
      const message = body ? JSON.stringify(body) : undefined
      const call = request(
        {
          host: '127.0.0.1',
          port,
          path,
          method: body ? 'POST' : 'GET',
          agent: false,
          headers: {
            ...headers,
            cookie,
            'X-Featfolk': '1',
            ...(body ? { 'X-Featfolk-Actor': 'guest', 'Content-Type': 'application/json' } : {}),
          },
        },
        (response) => {
          const chunks: Buffer[] = []
          response.on('data', (data) => chunks.push(data))
          response.on('error', reject)
          response.on('end', () =>
            resolve({
              status: response.statusCode!,
              headers: response.headers,
              text: Buffer.concat(chunks).toString('utf8'),
            }),
          )
        },
      )
      call.setTimeout(12_000, () => call.destroy(new Error('Local release request timed out.')))
      call.on('error', reject)
      call.end(message)
    })
}
type Call = ReturnType<typeof loopback>
async function exercise(runtime: Runtime, test: (call: Call, flush: () => Promise<void>) => Promise<void>) {
  assert.equal(runtime.host, '127.0.0.1')
  const instance = await start({ ...runtime, port: 0 })
  try {
    const address = instance.server.address()
    assert(address && typeof address === 'object')
    await test(loopback(address.port, runtime.origin), instance.flush)
  } finally {
    await instance.stop()
  }
}
async function inspect(call: Call, cookie = ''): Promise<Snapshot> {
  const response = await call('/api/v1/state', cookie)
  assert.equal(response.status, 200)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert(response.headers.etag)
  return JSON.parse(response.text).data
}
async function checkAssets(call: Call) {
  const front = await call('/')
  assert.equal(front.status, 200)
  const paths = [...front.text.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
  assert(paths.some((s) => s.endsWith('.js')))
  assert(paths.some((s) => s.endsWith('.css')))
  for (const url of [
    ...paths,
    '/creator/login',
    '/brand/login',
    '/privacy',
    '/terms',
    '/media/tara.webp',
    '/third-party-licenses.md',
  ]) {
    const item = await call(url)
    assert.equal(item.status, 200, 'Unavailable release asset ' + url)
    assert(item.text.length > 0)
  }
  for (const path of [
    '/data/local-demo.sqlite',
    '/data/members.sqlite',
    '/server/index.ts',
    '/.env',
    '/render.yaml',
  ]) {
    assert.equal((await call(path)).status, 404, 'Unexpected public file ' + path)
  }
  for (const path of ['/healthz', '/readyz']) assert.equal((await call(path)).status, 200)
}

const workspace = mkdtempDisposableSync(join(tmpdir(), 'featfolk-release-'))
try {
  const practice = settings({ FEATFOLK_DB: join(workspace.path, 'demo.sqlite') }, [])
  const members = settings(productionInputs(join(workspace.path, 'members.sqlite')), [])
  const {
    launch: { mail },
    messages,
  } = mailHarness()
  members.launch!.mail = mail
  await exercise(practice, async (call) => {
    await checkAssets(call)
    const data = await inspect(call)
    assert.equal(data.demoEnabled, true)
    assert.equal(data.demoOptions?.length, 14)
    assert.equal(data.profiles.length, 14)
    assert.equal(data.briefs.length, 8)
    assert.equal(data.collabs.length, 0)
  })
  const before = await runOperation(members, ['preflight'])
  assert(typeof before === 'object' && 'storage' in before && before.storage === 'uninitialized')
  await runOperation(members, ['init'])
  const ready = await runOperation(members, ['preflight'])
  assert(typeof ready === 'object' && 'storage' in ready && ready.storage === 'bound')
  const user = { role: 'creator', email: 'install@example.test', password: secret() }
  let cookie = ''
  await exercise(members, async (call, flush) => {
    await checkAssets(call)
    const empty = await inspect(call)
    assert.equal(empty.demoEnabled, false)
    assert.equal(empty.profiles.length, 0)
    assert.equal(empty.briefs.length, 0)
    assert.equal(empty.demoOptions, undefined)
    assert.equal(empty.site?.payments, 'off')
    const code = await call('/api/v1/auth/email-code', '', {
      role: user.role,
      email: user.email,
      purpose: 'signup',
    })
    assert.equal(code.status, 202)
    await flush()
    assert(messages[0]?.code)
    const response = await call('/api/v1/auth/register', '', {
      ...user,
      name: 'Installation check',
      emailCode: messages[0].code,
      policyVersion: empty.site!.policyVersion,
      adult: true,
    })
    assert.equal(response.status, 201)
    const session = response.headers['set-cookie']?.[0]
    assert(session && session.startsWith('__Host-featfolk='))
    assert(session.includes('Secure') && session.includes('HttpOnly') && /SameSite=Lax/i.test(session))
    assert(!/Domain=/i.test(session))
    cookie = session.split(';')[0]
    const data = await inspect(call, cookie)
    assert.equal(data.me?.role, 'creator')
    assert.equal(data.me.published, false)
    assert.equal(data.emailVerified, true)
    assert.equal(data.termsAccepted, true)
    assert.equal((await inspect(call)).profiles.length, 0)
  })
  await exercise(members, async (call) => {
    const returning = await inspect(call, cookie)
    assert.equal(returning.me?.name, 'Installation check')
    assert.equal(returning.me.published, false)
    assert.equal((await inspect(call)).me, null)
  })
  const backup = join(workspace.path, 'backup.sqlite')
  await runOperation(members, ['backup', backup])
  const other = { ...members, database: join(workspace.path, 'restored.sqlite') }
  await runOperation(other, ['restore', backup])
  await exercise(other, async (call) => {
    assert.equal((await inspect(call, cookie)).me, null)
    assert.equal((await call('/api/v1/auth/login', '', user)).status, 200)
  })
  console.log(
    'Release passed for assets, probes, practice accounts, verified signup, restart and restored access.',
  )
} finally {
  workspace.remove()
}
