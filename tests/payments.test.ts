import { expect, it } from 'vitest'
import { openStore } from '../server/db/store.ts'

it('installs the operator bindings, immutable fee attempts and webhook inbox in a new database', () => {
  const store = openStore(':memory:', false)
  try {
    for (const table of ['payout_accounts', 'payments', 'payment_events']) {
      expect(store.one("SELECT name FROM sqlite_schema WHERE name=? AND type='table'", table)).toEqual({
        name: table,
      })
    }
  } finally {
    store.close()
  }
})
