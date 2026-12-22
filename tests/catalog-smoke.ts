import assert from 'node:assert/strict'
import { mkdtempDisposableSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { settings, start } from '../server/runtime.ts'
import { openStore } from '../server/db/store.ts'
import { acceptTerms, verify, bindOwnership } from '../server/people/ownership.ts'
import { createPerson, blankProfile, editProfile } from '../server/people/profiles.ts'
import { mailHarness } from './launch-fixture.ts'
import type { Snapshot } from '../shared/contracts.ts'

// Fixed, small local consistency check. It never accepts a target URL, private filename, token or operator settings.
const work = mkdtempDisposableSync(join(tmpdir(), 'featfolk-catalog-'))
const database = join(work.path, 'directory.sqlite')
const { launch } = mailHarness()
const population = 1000
function populate() {
  const db = openStore(database, false)
  try {
    bindOwnership(db, launch)
    const ids = db.transaction(() => {
      const listed = new Set<string>()
      for (let i = 0; i < population; i++) {
        const published = i % 2 === 0
        const marker = published ? 'Visible studio ' : 'Offstage draft '
        const fields = {
          ...blankProfile(marker + i),
          headline: marker + 'work',
          country: 'India',
          city: 'Chennai',
          categories: ['Design'],
          languages: ['Tamil', 'English'],
          remote: true,
          published,
          portfolio: [
            { title: 'A test piece', role: 'Designer', url: 'https://work.example.test/' + i, image: '' },
          ],
        }
        const id = createPerson(db, i % 4 < 2 ? 'creator' : 'brand', fields, {
          email: 'test' + i + '@example.test',
          password: 'disabled',
        })
        verify(db, id)
        acceptTerms(db, id, launch.site, { adult: true, policyVersion: launch.site.policyVersion })
        if (published) listed.add(id)
      }
      return listed
    })
    return ids
  } finally {
    db.close()
  }
}
async function observe(expected: Set<string>) {
  const service = await start({
    ...settings({ FEATFOLK_DEMO: '0', FEATFOLK_DB: database }, []),
    port: 0,
    launch,
  })
  try {
    const address = service.server.address()
    assert(address && typeof address !== 'string')
    const get = (tag?: string) =>
      fetch('http://127.0.0.1:' + address.port + '/api/v1/state', {
        headers: tag ? { 'If-None-Match': tag } : {},
      })
    async function catalog(reply: Response) {
      assert.equal(reply.status, 200)
      const tag = reply.headers.get('etag')
      assert(tag)
      const text = await reply.text()
      const parsed: Snapshot = JSON.parse(text).data
      assert.equal(parsed.me, null)
      assert.equal(parsed.email, null)
      assert.equal(parsed.profiles.length, expected.size)
      assert(parsed.profiles.every((p) => p.published && expected.has(p.id)))
      assert(!text.includes('Offstage draft') && !text.includes('password') && !text.includes('disabled'))
      assert(!/test\d+@example\.test/.test(text))
      return { tag, bytes: Buffer.byteLength(text), gzipBytes: gzipSync(text).length }
    }
    const initial = await catalog(await get())
    for (let i = 0; i < 100; i++) {
      const reply = await get(initial.tag)
      assert.equal(reply.status, 304)
      assert.equal((await reply.arrayBuffer()).byteLength, 0)
    }
    const target = expected.values().next().value!
    const operator = openStore(database, false)
    try {
      operator.transaction(() => editProfile(operator, target, { published: false }))
    } finally {
      operator.close()
    }
    expected.delete(target)
    const changed = await catalog(await get(initial.tag))
    assert.notEqual(changed.tag, initial.tag)
    console.log(
      JSON.stringify({
        members: population,
        publicProfiles: population / 2,
        initialBytes: initial.bytes,
        gzipBytes: initial.gzipBytes,
        unchangedWithoutBody: 100,
        publicAfterHide: expected.size,
      }),
    )
  } finally {
    await service.stop()
  }
}
try {
  await observe(populate())
} finally {
  work.remove()
}
