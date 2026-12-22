import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtempDisposableSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { Store } from '../server/db/store.ts'
import { now, openStore } from '../server/db/store.ts'
import { restrict } from '../server/db/moderation.ts'
import { resolveReport } from '../server/db/operations.ts'
import { backupTo, restoreDatabase } from '../server/db/backup.ts'
import { blankProfile, createPerson, person } from '../server/people/profiles.ts'
import { exportAccount } from '../server/people/export.ts'
import { getRecord, inbox } from '../server/market/history.ts'
import { decide, propose } from '../server/market/negotiation.ts'
import { block, report } from '../server/market/safety.ts'
import { snapshot } from '../server/market/snapshot.ts'
import { closeMember, trustCommand } from '../server/trust/index.ts'

let db: Store
let maker: string
let studio: string
const disconnect = vi.fn()
const reason = 'Both parties cannot continue within the safety restrictions.'
const terms = {
  mode: 'mixed',
  currency: 'INR',
  fee: 3200,
  perk: 'One edition by post',
  payment: 'Seven days after approval',
  work: 'Design one poster',
  rights: 'Local print use for thirty days',
  credit: 'Artist name',
  due: '2099-07-09',
  revisions: 2,
  posting: false,
}
const profile = (name: string) => ({
  ...blankProfile(name),
  published: true,
  headline: 'Studio',
  categories: ['Music'],
  remote: true,
})
const command = (...args: string[]) => trustCommand(db, args, disconnect)
const issue = (id: string) =>
  report(db, maker, { profileId: studio, collabId: id, reason: 'Please review the frozen agreement.' })
const resolve = (reference: string, explanation = reason) => command('close-work', reference, explanation)
const invite = (title = 'Album launch') =>
  propose(db, studio, { recipientId: maker, makerId: maker, title, message: 'New release poster', terms }).id
const act = (actor: string, id: string, extra: object) =>
  decide(db, actor, id, { version: getRecord(db, id, actor).version, ...extra })
const start = (title?: string) => {
  const id = invite(title)
  act(maker, id, { action: 'accept' })
  return id
}

beforeEach(() => {
  db = openStore(':memory:', false)
  maker = createPerson(db, 'creator', profile('Artist'), { email: 'artist@example.test', password: 'unused' })
  studio = createPerson(db, 'brand', profile('Studio'), { email: 'studio@example.test', password: 'unused' })
  disconnect.mockReset()
})
afterEach(() => db.close())

it('ends only the reported frozen work, clears cancellation and appends a private decision without impersonating either member', () => {
  const id = invite()
  const other = start('Other active work')
  act(maker, id, { action: 'counter', text: 'Please update the fee.', terms: { ...terms, fee: 4100 } })
  act(studio, id, { action: 'accept' })
  act(maker, id, { action: 'cash-received' })
  act(maker, id, { action: 'submit', url: 'https://example.test/poster' })
  act(studio, id, { action: 'cancel-request', text: 'We need to end this project.' })
  const before = getRecord(db, id, maker)
  const history = inbox(db, maker, new Set()).find((c) => c.id === id)!.history
  const ref = issue(id)
  block(db, studio, maker, true)
  expect(() => db.transaction(() => closeMember(db, maker))).toThrow(/report/i)
  expect(resolve(ref)).toMatch(/cancelled/i)
  const current = getRecord(db, id, maker)
  expect(current).toEqual({
    ...before,
    stage: 'cancelled',
    cancelBy: null,
    version: before.version + 1,
    updatedAt: expect.any(String),
  })
  expect(current).toMatchObject({
    terms: { fee: 4100 },
    cashReceived: true,
    perkReceived: false,
    revisionsUsed: 0,
  })
  expect(getRecord(db, other, maker).stage).toBe('active')
  expect(db.one('SELECT 1 FROM blocks WHERE person=? AND target=?', studio, maker)).toBeDefined()
  expect(db.one('SELECT resolved_at FROM reports WHERE id=?', ref)).toEqual({
    resolved_at: expect.any(String),
  })
  const audit = {
    report: ref,
    collab: id,
    priorStage: 'submitted',
    version: current.version,
    closedAt: current.updatedAt,
  }
  expect(command('closed-work')).toEqual([audit])
  expect(command('closed-work', ref)).toEqual({ ...audit, reason })
  expect(() => command('closed-work', 'missing')).toThrow()
  for (const participant of [maker, studio]) {
    const view = snapshot(db, participant, false)
    expect(view.collabs.find((c) => c.id === id)).toMatchObject({
      stage: 'cancelled',
      blocked: true,
      history,
      unread: true,
    })
    expect(JSON.stringify(view)).not.toContain(reason)
    expect(JSON.stringify(exportAccount(db, participant, false))).not.toContain(reason)
  }
  expect(disconnect).not.toHaveBeenCalled()
  expect(() => resolve(ref)).toThrow()
  expect(() => resolve(issue(id))).toThrow()
  expect(command('closed-work')).toEqual([audit])
  expect(db.one('PRAGMA foreign_key_check')).toBeUndefined()
})

it('allows closure after an operator resolves a restriction without reversing the restriction or touching another dispute', () => {
  const id = start()
  const restriction = issue(id)
  restrict(db, restriction)
  expect(() => resolve(restriction)).toThrow()
  const ref = issue(id)
  resolve(ref)
  expect(getRecord(db, id, maker)).toMatchObject({
    stage: 'cancelled',
    cashReceived: false,
    perkReceived: false,
  })
  expect(db.one('SELECT reinstated_at FROM restrictions WHERE report=?', restriction)).toEqual({
    reinstated_at: null,
  })
  db.transaction(() => closeMember(db, maker))
  expect(command('closed-work', ref)).toMatchObject({ report: ref, collab: id, priorStage: 'active' })
  expect(db.one('PRAGMA foreign_key_check')).toBeUndefined()
})

it('rejects a standalone profile report, an unrelated participant and resolved or missing reports', () => {
  const id = start()
  block(db, maker, studio, true)
  const alone = report(db, maker, { profileId: studio, reason: 'Profile only report.' })
  const unrelated = createPerson(db, 'creator', profile('Third'), {
    email: 'third@example.test',
    password: 'unused',
  })
  db.run(
    "INSERT INTO reports(id,author,target,reason,collab,created_at) VALUES('foreign_pair',?,?,'Unrelated report',?,?)",
    unrelated,
    studio,
    id,
    now(),
  )
  const reviewed = issue(id)
  resolveReport(db, reviewed)
  for (const invalid of [alone, 'foreign_pair', 'missing', reviewed]) expect(() => resolve(invalid)).toThrow()
  expect(getRecord(db, id, maker).stage).toBe('active')
  expect(command('closed-work')).toEqual([])
})

it('prevents a unilateral cancellation on an unfrozen conversation or with an old report', () => {
  const id = start()
  const ref = issue(id)
  expect(() => resolve(ref)).toThrow(/contact|blocked|paused/i)
  block(db, maker, studio, true)
  block(db, maker, studio, false)
  expect(() => resolve(ref)).toThrow()
  db.run("UPDATE reports SET created_at='2001-01-01T00:00:00.000Z' WHERE id=?", ref)
  block(db, maker, studio, true)
  expect(() => resolve(ref)).toThrow(/changed|new report/i)
  expect(db.one('SELECT resolved_at FROM reports WHERE id=?', ref)).toEqual({ resolved_at: null })
  block(db, maker, studio, false)
  act(studio, id, { action: 'cancel-request', text: 'Shall we stop?' })
  act(maker, id, { action: 'cancel-accept' })
  block(db, maker, studio, true)
  expect(() => resolve(issue(id))).toThrow()
  expect(command('closed-work')).toEqual([])
})

it('keeps completed fees and pending offers intact and rejects empty, short, oversized or absent reasons', () => {
  const id = start()
  const pending = invite('Pending work')
  const fresh = start('Current work')
  act(maker, id, { action: 'submit', url: 'https://example.test/done' })
  act(studio, id, { action: 'complete' })
  const completed = getRecord(db, id, studio)
  block(db, maker, studio, true)
  expect(() => resolve(issue(id))).toThrow()
  expect(() => resolve(issue(pending))).toThrow()
  const ref = issue(fresh)
  for (const value of ['', '   ', 'Short', '..........', 'Hidden\u202eoverride', 'z'.repeat(1001)])
    expect(() => resolve(ref, value)).toThrow()
  expect(() => command('close-work', ref)).toThrow(/trust.md/i)
  expect(getRecord(db, id, studio)).toEqual(completed)
  expect(getRecord(db, pending, maker).stage).toBe('pending')
  expect(getRecord(db, fresh, maker).stage).toBe('active')
  expect(command('closed-work')).toEqual([])
})

it('requires a member-mode store and two real member accounts', () => {
  const id = start()
  const ref = issue(id)
  block(db, maker, studio, true)
  db.run("UPDATE instance SET mode='demo'")
  expect(() => resolve(ref)).toThrow(/member/i)
  db.run("UPDATE instance SET mode='member'")
  const demo = createPerson(db, 'brand', profile('Demo'), { demoHandle: 'sample' })
  studio = demo
  const sampleId = start('Sample work')
  block(db, maker, studio, true)
  expect(() => resolve(issue(sampleId))).toThrow()
  expect(command('closed-work')).toEqual([])
})

it('accepts a report in the opposite direction, preserving a prior perk acknowledgement', () => {
  const id = start()
  act(maker, id, { action: 'perk-received' })
  block(db, maker, studio, true)
  const ref = report(db, studio, {
    profileId: maker,
    collabId: id,
    reason: 'Please review the blocked project.',
  })
  resolve(ref)
  expect(getRecord(db, id, maker)).toMatchObject({
    stage: 'cancelled',
    perkReceived: true,
    cashReceived: false,
  })
  db.transaction(() => closeMember(db, studio))
  expect(command('closed-work', ref)).toMatchObject({ priorStage: 'active' })
})

it('rolls back the agreement and report together if the audit cannot be written', () => {
  const id = start()
  block(db, maker, studio, true)
  const ref = issue(id)
  const current = getRecord(db, id, studio)
  db.run('DROP TABLE operator_closures')
  expect(() => resolve(ref)).toThrow()
  expect(getRecord(db, id, studio)).toEqual(current)
  expect(db.one('SELECT resolved_at FROM reports WHERE id=?', ref)).toEqual({ resolved_at: null })
})

it('preserves the URL reservation and private decision across a scrubbed restore', async () => {
  const id = start()
  const handle = person(db, maker).handle
  block(db, maker, studio, true)
  const ref = issue(id)
  resolve(ref)
  db.transaction(() => closeMember(db, maker))
  const temp = mkdtempDisposableSync(join(tmpdir(), 'featfolk-trust-'))
  try {
    const copy = await backupTo(db, join(temp.path, 'backup.sqlite'))
    const restored = await restoreDatabase(copy, join(temp.path, 'restored.sqlite'), false)
    const fresh = openStore(restored, false)
    try {
      expect(trustCommand(fresh, ['closed-work', ref], disconnect)).toMatchObject({
        report: ref,
        collab: id,
        reason,
      })
      const replacement = createPerson(fresh, 'creator', profile('Artist'), {
        email: 'artist@example.test',
        password: 'unused',
      })
      expect(person(fresh, replacement).handle).not.toBe(handle)
      expect(inbox(fresh, replacement, new Set())).toEqual([])
      expect(getRecord(fresh, id, studio)).toMatchObject({ stage: 'cancelled' })
      expect(fresh.one('PRAGMA foreign_key_check')).toBeUndefined()
    } finally {
      fresh.close()
    }
  } finally {
    temp.remove()
  }
})
