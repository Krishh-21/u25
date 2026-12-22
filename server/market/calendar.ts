import type { Store } from '../db/store.ts'
import { now } from '../db/store.ts'
import { check, conflict } from '../errors.ts'
import { getRecord, other } from './history.ts'
import { isBlocked } from './safety.ts'

// Keep user text inside a single iCalendar TEXT value. Expense details and messages stay in the app.
function escapeTitle(title: string) {
  return title.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/[\\,;]/g, (ch) => '\\' + ch)
}

// RFC 5545 folds at 75 octets. Keep every UTF-8 code point intact including the continuation's space.
function fold(value: string) {
  let line = ''
  let result = ''
  for (const character of value) {
    if (Buffer.byteLength(line) + Buffer.byteLength(character) > 75) {
      result += line + '\r\n'
      line = ' '
    }
    line += character
  }
  return result + line
}

export function calendarFile(store: Store, person: string, id: string) {
  const project = getRecord(store, id, person)
  check(!isBlocked(store, person, other(project, person)), 'Contact is paused.', 403, 'FORBIDDEN')
  if (!['active', 'submitted'].includes(project.stage)) conflict('This project has no outstanding deadline.')
  const stamp = now()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
  const title = escapeTitle(project.title)
  const kind = project.terms.mode === 'gift' ? 'Gift due' : 'Delivery due'
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Featfolk//Project dates//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + project.id + '@featfolk.invalid',
    'DTSTAMP:' + stamp,
    'DTSTART;VALUE=DATE:' + project.terms.due.replaceAll('-', ''),
    'DURATION:P1D',
    'SUMMARY:' + kind + ' – ' + title,
    'CLASS:PRIVATE',
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n')
}
