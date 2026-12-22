import type { Store } from '../db/store.ts'
import { isRestricted } from '../db/moderation.ts'
import { check } from '../errors.ts'
import { person } from '../people/profiles.ts'
import type { Profile } from '../../shared/contracts.ts'

export function member(store: Store, id: string): Profile {
  const profile = person(store, id)
  check(!profile.demo, 'Choose a member account.', 403, 'DEMO')
  check(!isRestricted(store, id), 'This account cannot make changes.', 403, 'RESTRICTED')
  return profile
}

export const dayAgo = () => new Date(Date.now() - 86_400_000).toISOString()
