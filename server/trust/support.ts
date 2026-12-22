import { z } from 'zod'
import { supportTopics } from '../../shared/contracts.ts'
import type { SupportCase } from '../../shared/contracts.ts'
import type { Store } from '../db/store.ts'
import { identifier, now } from '../db/store.ts'
import { check, missing } from '../errors.ts'
import { member, dayAgo } from './member.ts'

const request = z.strictObject({ topic: z.enum(supportTopics), message: z.string().trim().min(10).max(2000) })
const answerText = z.string().trim().min(3).max(2000)
const dailyRequests = 10
type Summary = Pick<SupportCase, 'id' | 'topic' | 'createdAt'> & { person: string }
type CaseRow = Pick<SupportCase, 'id' | 'topic' | 'message' | 'createdAt'> & {
  answer: string | null
  resolvedAt: string | null
}

export function support(store: Store, id: string, input: unknown): void {
  const { topic, message } = request.parse(input)
  member(store, id)
  const recent = store.one<{ n: number }>(
    'SELECT count(*) n FROM support_cases WHERE person=? AND created_at>=?',
    id,
    dayAgo(),
  )!
  check(
    recent.n < dailyRequests,
    'Too many requests today. Please use the support email if urgent.',
    429,
    'LIMIT',
  )
  store.run(
    `INSERT INTO support_cases(id,person,topic,message,created_at) VALUES(?,?,?,?,?)`,
    identifier('case'),
    id,
    topic,
    message,
    now(),
  )
}

export function memberCases(store: Store, id: string): SupportCase[] {
  const rows = store.all<CaseRow>(
    `SELECT id,topic,message,created_at createdAt,answer,resolved_at resolvedAt
    FROM support_cases WHERE person=? ORDER BY rowid DESC`,
    id,
  )
  return rows.map(({ answer, resolvedAt, ...item }) =>
    answer && resolvedAt ? { ...item, answer, resolvedAt } : item,
  )
}

export function openCases(store: Store): Summary[] {
  return store.all<Summary>(`SELECT id,person,topic,created_at createdAt FROM support_cases
    WHERE resolved_at IS NULL ORDER BY created_at,rowid`)
}

export function openCase(store: Store, id: string): Summary & { message: string } {
  const row = store.one<Summary & { message: string }>(
    `SELECT id,person,topic,message,created_at createdAt
    FROM support_cases WHERE id=? AND resolved_at IS NULL`,
    id,
  )
  missing(row, 'Open case')
  return row
}

export function answerCase(store: Store, id: string, text: string): string {
  const answer = answerText.parse(text)
  return store.transaction(() => {
    const item = openCase(store, id)
    if (store.one('SELECT 1 FROM closed_members WHERE person=?', item.person)) {
      store.run('DELETE FROM support_cases WHERE id=?', id)
      return 'Case closed. The account is closed and cannot receive a reply.'
    }
    store.run('UPDATE support_cases SET answer=?,resolved_at=? WHERE id=?', answer, now(), id)
    return 'Answer saved for the member.'
  })
}
