import { expect, it } from 'vitest'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import request from 'supertest'
import { settings, start } from '../server/runtime.ts'

it('generates safe, public-only metadata for a profile, a work sample and an opportunity', async () => {
  const root = mkdtempSync(join(tmpdir(), 'featfolk-share-'))
  mkdirSync(join(root, 'dist'))
  writeFileSync(
    join(root, 'dist/index.html'),
    '<html><head><title>Featfolk</title><meta name="description" content="Welcome" /></head><body>Page</body></html>',
  )
  const service = await start({ ...settings({}, [], root), port: 0, database: ':memory:' })
  try {
    const guest = request(service.server)
    const owner = request.agent(service.server)
    const headers = { 'X-Featfolk': '1' }
    const page = (route: string) => guest.get(route).set('Accept', 'text/html')
    const profile = await page('/p/tara')
    expect(profile.text).toContain('property="og:title" content="Tara Mehta')
    expect(profile.text).toContain('/media/tara.webp')
    const photo = (name: string) => `rel="preload" as="image" fetchpriority="high" href="/media/${name}.webp"`
    expect(profile.text).toContain(photo('tara'))
    for (const route of ['/', '/creators']) {
      const front = (await page(route)).text
      expect(front.match(/as="image"/g)).toHaveLength(2)
      expect(front).toContain(photo('tara'))
    }
    expect((await page('/settings')).text).not.toContain('as="image"')
    const sample = await page('/p/tara/work/1')
    expect(sample.text).toContain('Above the city')
    expect(sample.text).toContain('/media/rooftop.webp')
    const signedIn = await owner.post('/api/v1/auth/demo').set(headers).send({ profileId: 'sample_tara' })
    const [brief] = signedIn.body.data.briefs
    const listing = await page('/briefs/' + brief.id)
    expect(listing.text).toContain(brief.title)
    expect(listing.text).toContain(brief.image)
    const draft = 'Bags & "Prints" </title> <em>story</em>'
    await owner.patch('/api/v1/me').set(headers).send({ name: draft }).expect(200)
    const updated = await page('/p/tara')
    expect(updated.text).not.toContain('<em>story')
    expect(updated.text).toContain('Bags &amp; &quot;Prints&quot;')
    await owner.patch('/api/v1/me').set(headers).send({ published: false }).expect(200)
    for (const route of ['/p/tara', '/p/tara/work/1', '/inbox/private', '/settings']) {
      const metadata = await page(route)
      expect(metadata.text).not.toContain('Bags')
      expect(metadata.text).not.toContain('Above the city')
      expect(metadata.text).toContain('noindex')
    }
    expect((await page('/p/no-such-account')).text).toContain('noindex')
  } finally {
    await service.stop()
    rmSync(root, { recursive: true, force: true })
  }
})
