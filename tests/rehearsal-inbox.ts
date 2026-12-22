import type { Delivery } from '../server/people/mail.ts'
import type { LaunchSite } from '../shared/contracts.ts'

export const rehearsalSite: LaunchSite = {
  operator: 'Local rehearsal',
  supportEmail: 'support@example.test',
  payments: 'off',
  policyVersion: 'rehearsal',
  rehearsal: true,
}

/** Local terminal only. The container does not contain this module or any test transports. */
export function rehearsalInbox() {
  const pending = new Map<string, { code: string; expires: number }>()
  const send = async ({ email, code, kind }: Delivery) => {
    if (!email.endsWith('@example.test')) throw new Error('Use @example.test in a rehearsal.')
    if (code) pending.set(email, { code, expires: Date.now() + 600_000 })
    else if (kind !== 'alert') pending.delete(email)
  }
  const take = (input: string) => {
    const email = input.trim().toLowerCase()
    const item = pending.get(email)
    pending.delete(email)
    if (item && item.expires > Date.now()) return item.code
  }
  return { send, take }
}
