import { expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../server/app.ts'
import { mailHarness, secret } from './launch-fixture.ts'

const template =
  '<html><head><title>Featfolk</title><meta name="description" content="Welcome"></head><body></body></html>'
const origin = 'https://site.example.test'
const host = { Host: 'site.example.test', 'X-Forwarded-Proto': 'https', 'X-Featfolk': '1', Origin: origin }

it('publishes canonical public policy pages, keeps private pages and hidden accounts out of discovery', async () => {
  const { messages, launch } = mailHarness()
  launch.site.rehearsal = false
  const service = createApp({ database: ':memory:', origin, launch })
  try {
    const app = request(service.app)
    const index = () => app.get('/sitemap.xml').set(host)
    await app
      .get('/robots.txt')
      .set(host)
      .expect(200, /Sitemap: https:\/\/site.example.test\/sitemap.xml/)
    const links = await index().expect(200).expect('Content-Type', /xml/)
    for (const path of ['/terms', '/privacy', '/support', '/creators', '/brands', '/briefs']) {
      const html = service.page(template, path, 'http://untrusted.test')
      expect(html).toContain('rel="canonical" href="' + origin + path + '"')
      expect(html).not.toContain('noindex')
      expect(links.text).toContain('<loc>' + origin + path + '</loc>')
    }
    for (const path of ['/creator/login', '/brand/signup', '/workspace', '/settings', '/inbox', '/unknown']) {
      expect(service.page(template, path, origin)).toContain('noindex')
      expect(links.text).not.toContain(origin + path)
    }
    const email = 'listing@example.test'
    await app
      .post('/api/v1/auth/email-code')
      .set(host)
      .send({ role: 'creator', purpose: 'signup', email })
      .expect(202)
    await service.flush()
    const registered = await app
      .post('/api/v1/auth/register')
      .set(host)
      .send({
        role: 'creator',
        name: 'Public name',
        email,
        password: secret(),
        emailCode: messages[0].code,
        adult: true,
        policyVersion: launch.site.policyVersion,
      })
      .expect(201)
    const cookie = registered.get('set-cookie')![0].split(';')[0]
    const edit = (body: object) =>
      app.patch('/api/v1/me').set(host).set('Cookie', cookie).send(body).expect(200)
    const profile = origin + '/p/' + registered.body.data.me.handle
    expect((await index()).text).not.toContain(profile)
    await edit({ published: true, remote: true, headline: 'Testing discovery', categories: ['Test'] })
    const visible = await index()
    expect(visible.text).toContain(profile)
    expect(visible.text).not.toContain(email)
    await edit({ published: false })
    expect((await index()).text).not.toContain(profile)
    expect(service.page(template, '/p/public-name', origin)).toContain('noindex')
  } finally {
    service.close()
  }
})
it('keeps rehearsal and practice catalogs out of public search', async () => {
  for (const config of [{ demo: true }, { launch: mailHarness().launch }]) {
    const service = createApp({ database: ':memory:', ...config })
    try {
      const client = request(service.app)
      await client.get('/robots.txt').expect(200, /Disallow: \//)
      await client.get('/sitemap.xml').expect(404)
      expect(service.page(template, '/', 'http://127.0.0.1')).toContain('noindex')
    } finally {
      service.close()
    }
  }
})
