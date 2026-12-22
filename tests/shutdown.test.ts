import { once } from 'node:events'
import { mkdtempDisposableSync, mkdirSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { expect, it } from 'vitest'
import { runOperation } from '../server/db/commands.ts'
import { openStore, now } from '../server/db/store.ts'
import { reserve } from '../server/payments/ledger.ts'
import { blankProfile, createPerson } from '../server/people/profiles.ts'
import { settings, start } from '../server/runtime.ts'
import { checkoutHarness, productionInputs } from './launch-fixture.ts'

it('drains provider decisions after the caller disconnects and commits the event before closing storage', async () => {
  const work = mkdtempDisposableSync(join(tmpdir(), 'featfolk-drain-'))
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const provider = checkoutHarness()
  const runtime = settings(productionInputs(join(work.path, 'members.sqlite')), [], work.path)
  const gateway = {
    ...provider.gateway,
    verify: () => true,
    inspect: async (input: Parameters<typeof provider.gateway.inspect>[0]) => {
      entered.resolve()
      await released.promise
      return provider.gateway.inspect(input)
    },
  }
  const launch = { ...runtime.launch!, gateway, site: { ...runtime.launch!.site, payments: 'test' as const } }
  const config = { ...runtime, port: 0, launch }
  let service: Awaited<ReturnType<typeof start>> | undefined
  try {
    mkdirSync(join(work.path, 'dist'))
    writeFileSync(join(work.path, 'dist', 'index.html'), '<html></html>')
    await runOperation(config, ['init'])
    const db = openStore(config.database, false)
    const { reference } = (() => {
      try {
        const user = (role: 'creator' | 'brand') =>
          createPerson(db, role, blankProfile(role), { password: 'disabled', email: role + '@example.test' })
        const maker = user('creator')
        const payer = user('brand')
        db.run(
          "INSERT INTO collabs VALUES('work',?,?,NULL,'Print',2,?,'completed','{}')",
          maker,
          payer,
          now(),
        )
        return reserve(db, {
          collab: 'work',
          payer,
          maker,
          version: 2,
          mode: 'test',
          amount: 5000,
          account: provider.account,
          product: provider.product,
        })
      } finally {
        db.close()
      }
    })()
    provider.settle()
    service = await start(config)
    const address = service.server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a loopback server')
    const client = request({
      host: '127.0.0.1',
      port: address.port,
      method: 'POST',
      path: '/api/v1/webhooks/razorpay',
      headers: {
        Host: 'site.example.test',
        'X-Forwarded-Proto': 'https',
        'X-Razorpay-Event-Id': 'test_disconnected',
        'Content-Type': 'application/json',
      },
    })
    client.on('error', () => {
      /* Deliberately disconnected. */
    })
    client.end(
      JSON.stringify({
        event: 'payment_link.paid',
        payload: { payment_link: { entity: { reference_id: reference } } },
      }),
    )
    await entered.promise
    const closed = once(service.server, 'close')
    client.destroy()
    const stopped = service.stop()
    await closed
    await setImmediate()
    released.resolve()
    await stopped
    const reader = openStore(config.database, false)
    try {
      expect(reader.one('SELECT status FROM payments WHERE reference=?', reference)).toEqual({
        status: 'settled',
      })
      expect(
        reader.one('SELECT count(*) AS events FROM payment_events WHERE reference=?', reference),
      ).toEqual({ events: 1 })
    } finally {
      reader.close()
    }
  } finally {
    released.resolve()
    await service?.stop()
    work.remove()
  }
})
