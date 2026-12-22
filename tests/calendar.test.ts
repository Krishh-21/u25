import request from 'supertest'
import { expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import type { Collab } from '../shared/contracts.ts'

it('exports private calendar events only for participants with an accepted outstanding deadline', async () => {
  const service = createApp({ database: ':memory:', demo: true, rateLimit: false })
  try {
    const root = '/api/v1/'
    const headers = { 'X-Featfolk': '1' }
    const login = async (name: string) => {
      const c = request.agent(service.app)
      await c
        .post(root + 'auth/demo')
        .set(headers)
        .send({ profileId: 'sample_' + name })
        .expect(200)
      return c
    }
    const creator = await login('tara')
    const brand = await login('goodform')
    const stranger = await login('dev')
    const inbox: Collab[] = (await creator.get(root + 'state')).body.data.collabs
    const pending = inbox.find((c) => c.stage === 'pending')!
    const download = (id: string) => root + 'collabs/' + id + '/deadline.ics'
    await creator.get(download(pending.id)).expect(409)
    await request(service.app).get(download(pending.id)).expect(401)
    await stranger.get(download(pending.id)).expect(404)
    const title = 'जून का शूट, मुंबई; उड़ान और रंग 🎬🎬🎬🎬🎬🎬🎬🎬🎬🎬🎬\nATTENDEE:demo'
    const proposal = {
      title,
      recipientId: 'sample_tara',
      makerId: 'sample_tara',
      terms: pending.terms,
      message: 'Private note here',
    }
    const sent = await brand
      .post(root + 'collabs')
      .set(headers)
      .send(proposal)
      .expect(201)
    const record = (sent.body.data.collabs as Collab[]).find((c) => c.title === title)!
    const route = root + 'collabs/' + record.id + '/events'
    await creator.post(route).set(headers).send({ action: 'accept', version: 1 }).expect(200)
    const result = await creator.get(download(record.id)).expect(200)
    expect(result.headers['content-type']).toContain('text/calendar')
    expect(result.headers['content-disposition']).toMatch(/attachment;.*\.ics/)
    expect(result.headers['cache-control']).toContain('no-store')
    const body = result.text
    expect(body).toContain('BEGIN:VCALENDAR\r\n')
    expect(body).toContain('DTSTART;VALUE=DATE:' + pending.terms.due.replaceAll('-', ''))
    expect(body).toContain('CLASS:PRIVATE')
    expect(body).not.toContain('VALARM')
    expect(body).toMatch(/DTSTAMP:\d{8}T\d{6}Z/)
    expect(body).not.toMatch(/Private note|22000|INR|\r\nATTENDEE:|\ufffd/)
    for (const line of body.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75)
    expect(body.replaceAll('\r\n ', '')).toContain('जून का शूट\\, मुंबई\\; उड़ान')
    await brand.get(download(record.id)).expect(200)
    await stranger.get(download(record.id)).expect(404)
    const block = root + 'blocks/sample_goodform'
    await creator.put(block).set(headers).expect(200)
    await creator.get(download(record.id)).expect(403)
    await brand.get(download(record.id)).expect(403)
    await creator.delete(block).set(headers).expect(200)
    await creator
      .post(route)
      .set(headers)
      .send({ action: 'submit', version: 2, url: 'https://example.org/sample' })
      .expect(200)
    await creator.get(download(record.id)).expect(200)
    await brand.post(route).set(headers).send({ action: 'complete', version: 3 }).expect(200)
    await creator.get(download(record.id)).expect(409)
  } finally {
    service.close()
  }
})
