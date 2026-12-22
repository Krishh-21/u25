import { it, expect } from 'vitest'
import request from 'supertest'
import { createApp } from '../server/app.ts'
import { secret } from './launch-fixture.ts'

it.each(['creator', 'brand'])(
  'keeps %s onboarding private, adds one sample without dropping existing work and rejects stale publishes',
  async (role) => {
    const site = createApp({ database: ':memory:', rateLimit: false })
    try {
      const local = request.agent(site.app)
      const patch = (fields: Record<string, unknown>, path = 'me/onboarding') =>
        local
          .patch('/api/v1/' + path)
          .set('X-Featfolk', '1')
          .send(fields)
      const publicList = async () => (await request(site.app).get('/api/v1/state')).body.data.profiles
      await patch({ headline: 'Before login' }).expect(401)
      await local
        .post('/api/v1/auth/register')
        .set('X-Featfolk', '1')
        .send({ role, name: 'Test member', email: role + '@example.test', password: secret() })
        .expect(201)
      const sample = (i: number) => ({
        title: 'Sample ' + i,
        image: '',
        role: 'Maker',
        url: 'https://work.example.test/' + i,
      })
      const existing = Array.from({ length: 11 }, (_, i) => sample(i + 1))
      await patch({ portfolio: existing }, 'me').expect(200)
      await patch({
        headline: 'Private headline',
        country: 'India',
        remote: true,
        categories: ['Art'],
      }).expect(200)
      expect(await publicList()).toEqual([])
      await patch({ portfolio: [] }).expect(400)
      await patch({ portfolio: [sample(0), sample(1)] }).expect(400)
      const result = await patch({ portfolio: [sample(0)] }).expect(200)
      expect(result.body.data.me.portfolio).toEqual([sample(0), ...existing])
      const retry = await patch({ portfolio: [sample(0)] }).expect(200)
      expect(retry.body.data.me.portfolio).toEqual([sample(0), ...existing])
      await patch({ portfolio: [sample(12)], published: true }).expect(409)
      expect(await publicList()).toEqual([])
      await patch({ headline: 'Published headline', published: true }).expect(200)
      await patch({ headline: 'Must stay private' }).expect(409)
      await patch({ published: false }).expect(409)
      const [listing] = await publicList()
      expect(listing.headline).toBe('Published headline')
      expect(listing.portfolio).toEqual([sample(0), ...existing])
    } finally {
      site.close()
    }
  },
)
