import type { Collab, LaunchSite, PaymentRecord, PaymentState } from '../../../shared/contracts.ts'

const hosts = new Set(['rzp.io', 'rzp.it', 'razorpay.com', 'www.razorpay.com'])
/** Only Razorpay’s own hosted pages may open. Anything else is dropped, including look-alikes, ports and embedded logins. */
export function hostedCheckout(url: string | undefined) {
  if (!url || !URL.canParse(url)) return undefined
  const { protocol, hostname, port, username, password, href } = new URL(url)
  return protocol === 'https:' && hosts.has(hostname) && !port && !username && !password ? href : undefined
}
/** The address goes straight to the browser. It is never kept in state, storage or a link on the page. */
export const leaveFor = (url: string) => window.location.assign(url)

const closed: PaymentState[] = ['settled', 'expired', 'cancelled']
/** Still being decided, so the maker can’t record the cash by hand yet. */
export const paymentOpen = (payment: PaymentRecord | undefined) => !!payment && !closed.includes(payment.status)
/** Support confirmed how a lost dispute or partial refund ended. The service can withdraw this, and it never counts as a receipt. */
export const finalOutcome = (payment: PaymentRecord | undefined) =>
  payment?.resolved === true && (payment.status === 'disputed' || payment.status === 'partially_refunded') ? payment.status : undefined
/** The money went back, in full or as support confirmed. Nobody is waiting for the fee any more, though it was never received. */
export const feeOver = (payment: PaymentRecord | undefined) => payment?.status === 'refunded' || !!finalOutcome(payment)
/** Anything unresolved keeps an account open. */
export const holdsAccount = (c: Collab) =>
  c.stage === 'active' || c.stage === 'submitted' || (paymentOpen(c.payment) && !feeOver(c.payment))

/** A payment made in test mode stays a test, whatever the site is set to later. */
export const isTestPayment = (site: LaunchSite, payment: PaymentRecord | undefined) => (payment?.mode ?? site.payments) === 'test'

/** Removes anything a payment provider added to a return address. It proves nothing, and it shouldn’t linger in history. */
export function withoutReturn(search: string) {
  const params = new URLSearchParams(search)
  const added = [...params.keys()].filter(key => key.startsWith('razorpay_'))
  if (!added.length) return search
  for (const key of added) params.delete(key)
  const rest = params.toString()
  return rest && '?' + rest
}
