import type { Store } from '../db/store.ts'
import { now, identifier } from '../db/store.ts'
import { conflict } from '../errors.ts'
import { getRecord, recordChange } from '../market/history.ts'
import { blankProfile, editProfile, retireHandle } from '../people/profiles.ts'
import { member } from './member.ts'
import { forgetSocial } from '../social/links.ts'

function endPending(store: Store, id: string, at: string): void {
  const offers = store.all<{ id: string }>(
    "SELECT id FROM collabs WHERE (sender=? OR recipient=?) AND stage='pending'",
    id,
    id,
  )
  for (const offer of offers) {
    const state = getRecord(store, offer.id, id)
    // Counteroffers change who can withdraw. End even blocked threads without sending free-form contact.
    const mine = state.proposerId === id
    recordChange(
      store,
      {
        ...state,
        stage: mine ? 'withdrawn' : 'declined',
        version: state.version + 1,
        updatedAt: at,
      },
      { action: mine ? 'withdraw' : 'decline', actorId: id, at },
    )
  }
}

function eraseListings(store: Store, id: string): void {
  store.run(
    `DELETE FROM saved WHERE person=? OR target=? OR target IN (
    SELECT id FROM briefs WHERE owner=?)`,
    id,
    id,
    id,
  )
  // Private agreements include their own terms. They remain readable without the original listing.
  store.run('UPDATE collabs SET brief=NULL WHERE brief IN (SELECT id FROM briefs WHERE owner=?)', id)
  store.run('DELETE FROM campaigns WHERE owner=?', id)
  store.run('DELETE FROM campaign_items WHERE target IN (SELECT id FROM briefs WHERE owner=?)', id)
  store.run('DELETE FROM drafts WHERE author=?', id)
  store.run('DELETE FROM draft_notes WHERE author=?', id)
  store.run(
    "DELETE FROM post_results WHERE collab IN (SELECT id FROM collabs WHERE json_extract(payload,'$.makerId')=?)",
    id,
  )
  store.run('DELETE FROM briefs WHERE owner=?', id)
  store.run('DELETE FROM media WHERE owner=?', id)
  forgetSocial(store, id)
  store.run('DELETE FROM profile_checks WHERE person=?', id)
  editProfile(store, id, { ...blankProfile('Closed member'), available: false, accepts: [], country: '' })
}

/** Run inside the caller's confirmation transaction, after checking payments and revoking provider access. */
export function closeMember(store: Store, id: string): void {
  const profile = member(store, id)
  if (
    store.one(
      `SELECT 1 FROM collabs WHERE (sender=? OR recipient=?) AND stage IN ('active','submitted')`,
      id,
      id,
    )
  ) {
    conflict(
      'Finish or resolve active work and submissions before closing your account. If contact is paused, report the collaboration and share the report ID with support.',
    )
  }

  const at = now()
  retireHandle(store, profile.handle)
  endPending(store, id, at)
  eraseListings(store, id)
  store.run('DELETE FROM seen WHERE person=?', id)
  store.run('DELETE FROM notice_state WHERE person=?', id)
  store.run('DELETE FROM alerts WHERE person=?', id)
  store.run('DELETE FROM blocks WHERE person=? OR target=?', id, id)
  store.run('DELETE FROM sessions WHERE person=?', id)
  store.run('DELETE FROM recovery WHERE person=?', id)
  // Retain open safety and payment issues for investigation. The operator discards them on resolution.
  store.run(
    `DELETE FROM support_cases WHERE person=? AND
    (topic NOT IN ('safety','payment') OR resolved_at IS NOT NULL)`,
    id,
  )

  // Keep the participant key for counterpart records. Neither value can pass login validation.
  store.run(
    "UPDATE people SET handle=?,email=?,password='!' WHERE id=?",
    identifier('closed'),
    identifier('removed'),
    id,
  )
  store.run('INSERT INTO closed_members(person,closed_at) VALUES(?,?)', id, at)
}
