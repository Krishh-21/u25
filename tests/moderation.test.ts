import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { openStore } from '../server/db/store.ts'
import { reviewReports } from '../server/db/operations.ts'
import { restrict, reinstate, restrictions, statistics } from '../server/db/moderation.ts'
import { runOperation } from '../server/db/commands.ts'
import type { Snapshot } from '../shared/contracts.ts'

let root: string
let database: string
let service: ReturnType<typeof createApp>
const header = { 'X-Featfolk': '1' }
const api = '/api/v1/'
const operate = (...args: string[]) => runOperation({ database, demo: true }, args)
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'featfolk-operator-'))
  database = join(root, 'workspace.sqlite')
  service = createApp({ database, demo: true, rateLimit: false })
})
afterEach(() => {
  service.close()
  rmSync(root, { recursive: true, force: true })
})

it('allows a reviewed restriction, freezes both sides and requires a deliberate return to public listing', async () => {
  const member = request.agent(service.app)
  const reporter = request.agent(service.app)
  const password = randomBytes(17).toString('base64url')
  const login = { role: 'brand', email: 'team@example.test', password }
  const before = await member
    .post(api + 'auth/register')
    .set(header)
    .send({ ...login, name: 'Studio Desk' })
    .expect(201)
  const account = before.body.data.me
  const publish = () =>
    member
      .patch(api + 'me')
      .set(header)
      .send({
        published: true,
        headline: 'A test business',
        city: 'Lucknow',
        categories: ['Illustration'],
      })
  await publish().expect(200)
  const state = await reporter
    .post(api + 'auth/demo')
    .set(header)
    .send({ profileId: 'sample_tara' })
    .expect(200)
  const draft = state.body.data.briefs[0]
  await member
    .post(api + 'briefs')
    .set(header)
    .send({
      title: 'New market listing',
      description: draft.description,
      category: draft.category,
      location: 'Lucknow',
      remote: true,
      languages: [],
      image: '',
      terms: draft.terms,
      deadline: draft.deadline,
    })
    .expect(201)
  const sent = await member
    .post(api + 'collabs')
    .set(header)
    .send({
      title: 'First idea',
      message: 'An illustration for our studio',
      recipientId: 'sample_tara',
      makerId: 'sample_tara',
      terms: draft.terms,
    })
    .expect(201)
  const id = sent.body.data.collabs[0].id
  const route = api + 'collabs/' + id + '/events'
  const decide = (action: string, version: number) =>
    reporter.post(route).set(header).send({ action, version, text: 'Test note' })
  await decide('accept', 1).expect(200)
  await reporter
    .post(api + 'reports')
    .set(header)
    .send({ profileId: account.id, collabId: id, reason: 'Test report after acceptance.' })
    .expect(201)
  const operator = openStore(database)
  try {
    const ticket = reviewReports(operator)[0].id
    expect(() => restrict(operator, 'unknown')).toThrow()
    expect(restrictions(operator)).toEqual([])
    await expect(operate('restrict', ticket)).resolves.toMatch(/restricted/)
    expect(restrictions(operator)).toMatchObject([{ report: ticket, target: 'studio-desk' }])
    expect(reviewReports(operator)).toEqual([])
    expect(() => restrict(operator, ticket)).toThrow()
    expect((await member.get(api + 'state')).body.data.me).toBeNull()
    await member
      .post(api + 'auth/login')
      .set(header)
      .send(login)
      .expect(403)
    await member
      .post(api + 'auth/login')
      .set(header)
      .send({ ...login, password: 'wrong' })
      .expect(401)
    await publish().expect(401)
    const publicState: Snapshot = (await request(service.app).get(api + 'state')).body.data
    expect(publicState.profiles.find((p) => p.id === account.id)).toBeUndefined()
    expect(publicState.briefs.find((b) => b.ownerId === account.id)).toBeUndefined()
    const view: Snapshot = (await reporter.get(api + 'state')).body.data
    expect(view.collabs.find((c) => c.id === id)).toMatchObject({
      stage: 'active',
      blocked: true,
      version: 2,
    })
    await decide('message', 2).expect(403)
    await expect(operate('reinstate', ticket)).resolves.toMatch(/restored/)
    expect(restrictions(operator)).toEqual([])
    expect(() => reinstate(operator, ticket)).toThrow()
    const resumed = await member
      .post(api + 'auth/login')
      .set(header)
      .send(login)
      .expect(200)
    expect(resumed.body.data.me.published).toBe(false)
    await decide('message', 2).expect(200)
    await publish().expect(200)
    const restored: Snapshot = (await request(service.app).get(api + 'state')).body.data
    expect(restored.profiles.find((p) => p.id === account.id)?.name).toBe('Studio Desk')
    expect(restored.briefs.filter((b) => b.ownerId === account.id)).toHaveLength(1)
  } finally {
    operator.close()
  }
})

it('gives operators totals with no handles, messages, fees, titles or contact details', async () => {
  const store = openStore(database)
  try {
    const summary = statistics(store)
    expect(summary).toMatchObject({
      members: { creators: 8, brands: 6 },
      opportunities: 8,
      openReports: 0,
      restricted: 0,
    })
    expect(summary.activity).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'peer',
          source: 'direct',
          mode: 'unpaid',
          proposed: 1,
          answered: 1,
          accepted: 1,
          completed: 0,
        }),
        expect.objectContaining({
          kind: 'brand',
          source: 'brief',
          mode: 'mixed',
          proposed: 1,
          answered: 0,
          accepted: 0,
          completed: 0,
        }),
        expect.objectContaining({
          kind: 'brand',
          source: 'direct',
          mode: 'mixed',
          proposed: 1,
          answered: 0,
          accepted: 0,
          completed: 0,
        }),
      ]),
    )
    expect(JSON.stringify(summary)).not.toMatch(/tara|kabir|studio|rooftop|22000|@|sample_|message|fee|name/i)
    const client = request.agent(service.app)
    await client
      .post(api + 'auth/demo')
      .set(header)
      .send({ profileId: 'sample_dev' })
    await client
      .post(api + 'reports')
      .set(header)
      .send({ profileId: 'sample_tara', reason: 'Sample report in demo mode' })
      .expect(201)
    expect(statistics(store).openReports).toBe(1)
    expect(() => restrict(store, reviewReports(store)[0].id)).toThrow(/sample/i)
  } finally {
    store.close()
  }
})

it('runs the operator commands on the selected copy only', async () => {
  await expect(operate('check')).resolves.toMatchObject({ ok: true, people: 14, collabs: 3 })
  await expect(operate('stats')).resolves.toMatchObject({ members: { creators: 8, brands: 6 } })
  await expect(operate('reports')).resolves.toEqual([])
  await expect(operate('restrictions')).resolves.toEqual([])
  await expect(operate('backup')).resolves.toContain('Backup saved')
  await expect(operate('cleanup')).resolves.toContain('removed 0')
  await expect(operate('restrict')).rejects.toThrow(/ID/)
  await expect(operate('resolve')).rejects.toThrow(/ID/)
  await expect(operate('reinstate')).rejects.toThrow(/ID/)
  await expect(operate('resolve', 'missing')).rejects.toThrow(/unavailable/)
  await expect(operate('unknown')).rejects.toThrow(/Select/)
  const missing = join(root, 'missing.sqlite')
  await expect(runOperation({ database: missing, demo: false }, ['check'])).rejects.toThrow(/No database/)
  expect(existsSync(missing)).toBe(false)
  await expect(runOperation({ database, demo: false }, ['cleanup'])).rejects.toThrow(/mode/)
  const client = request.agent(service.app)
  await client
    .post(api + 'auth/demo')
    .set(header)
    .send({ profileId: 'sample_dev' })
    .expect(200)
  await client
    .post(api + 'reports')
    .set(header)
    .send({ profileId: 'sample_tara', reason: 'Test report for the operator' })
    .expect(201)
  const operator = openStore(database)
  try {
    const ticket = reviewReports(operator)[0].id
    await expect(operate('resolve', ticket)).resolves.toMatch(/resolved/)
    expect(reviewReports(operator)).toEqual([])
  } finally {
    operator.close()
  }
})

it('starts the real CLI with the selected environment and reports failures via the exit code', () => {
  const run = (...args: string[]) =>
    execFileSync(process.execPath, ['server/ops.ts', ...args], {
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'test', FEATFOLK_DB: database, FEATFOLK_DEMO: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  expect(JSON.parse(run('check'))).toMatchObject({ ok: true, people: 14, briefs: 8, collabs: 3 })
  expect(JSON.parse(run('status'))).toMatchObject({ protected: false, paymentReview: 0, reports: 0 })
  expect(JSON.parse(run('stats')).activity).toHaveLength(3)
  expect(() => run('unknown')).toThrow()
})
