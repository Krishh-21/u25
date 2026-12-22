import { afterEach, beforeEach, expect, it } from 'vitest'
import request from 'supertest'
import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { createApp } from '../server/app.ts'

let service: ReturnType<typeof createApp>
const base = '/api/v1'
const headers = { 'X-Featfolk': '1' }
beforeEach(() => {
  service = createApp({ database: ':memory:', demo: false, rateLimit: false })
})
afterEach(() => service.close())

async function member(email: string) {
  const client = request.agent(service.app)
  await client
    .post(base + '/auth/register')
    .set(headers)
    .send({
      name: 'Aanya Shah',
      role: 'creator',
      email,
      password: randomBytes(20).toString('hex'),
    })
    .expect(201)
  return client
}

it('normalises uploaded images and only serves them while visible or to their owner', async () => {
  const owner = await member('a@example.test')
  const other = await member('b@example.test')
  const png = await sharp({ create: { width: 1800, height: 900, channels: 3, background: 'blue' } })
    .png()
    .toBuffer()
  const response = await owner
    .post(base + '/media')
    .set(headers)
    .type('image/png')
    .send(png)
    .expect(201)
  const { url } = response.body.data
  await owner.get(url).expect(200)
  await other.get(url).expect(404)
  await other
    .patch(base + '/me')
    .set(headers)
    .send({ avatar: url })
    .expect(400)
  await owner
    .patch(base + '/me')
    .set(headers)
    .send({
      headline: 'Real musician',
      categories: ['Music'],
      remote: true,
      published: true,
      portfolio: [{ title: 'Single', image: url, url: '', role: 'Producer' }],
    })
    .expect(200)
  const view = await other.get(url).expect(200)
  const metadata = await sharp(view.body).metadata()
  expect(metadata.format).toBe('webp')
  expect(metadata.width).toBeLessThanOrEqual(1600)
  for (const visitor of [other, other]) {
    const small = await visitor.get(url + '?size=small').expect(200)
    expect((await sharp(small.body).metadata()).format).toBe('webp')
    expect((await sharp(small.body).metadata()).width).toBeLessThanOrEqual(720)
  }
  await owner
    .patch(base + '/me')
    .set(headers)
    .send({ published: false })
    .expect(200)
  await other.get(url).expect(404)
  // A copy already made is no way around the same rule.
  await other.get(url + '?size=small').expect(404)
  await owner.get(url + '?size=small').expect(200)
})

it('rejects anonymous uploads, invalid content, disallowed formats and oversize data', async () => {
  const data = Buffer.from('invalid image')
  await request(service.app)
    .post(base + '/media')
    .set(headers)
    .type('image/png')
    .send(data)
    .expect(401)
  const owner = await member('a@example.test')
  const upload = (type: string, body: Buffer) =>
    owner
      .post(base + '/media')
      .set(headers)
      .type(type)
      .send(body)
  await upload('image/png', data).expect(400)
  await upload('image/svg+xml', Buffer.from('<svg></svg>')).expect(415)
  await upload('image/jpeg', Buffer.alloc(5 * 1024 * 1024 + 1)).expect(413)
})
