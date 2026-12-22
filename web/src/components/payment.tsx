import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../../shared/api.ts'
import type { Collab, LaunchSite, Mode, PaymentRecord, PaymentState, Profile, Terms } from '../../../shared/contracts.ts'
import type { Perspective } from '../lib/collab.ts'
import { feeOver, finalOutcome, hostedCheckout, isTestPayment, leaveFor, paymentOpen } from '../lib/checkout.ts'
import { hasCash, hasPerk, moment, money } from '../lib/format.ts'
import { useStore } from '../lib/store.tsx'
import { nameOf } from './people.tsx'
import { Button, Dialog, Form } from './ui.tsx'

/** What each provider state means, without promising more than it says. */
const states: Record<PaymentState, [name: string, meaning: string]> = {
  creating: ['Setting up', 'The payment page is being prepared. Don’t pay another way while this is open.'],
  open: ['Waiting for payment', 'The payment page is ready. Nothing has been paid yet. Don’t pay another way unless this shows as expired or cancelled.'],
  processing: ['Processing', 'Razorpay is working on it. Don’t pay again or another way while this is open.'],
  captured: ['Taken by Razorpay', 'Razorpay has taken the payment. It isn’t marked as sent to the maker’s account yet.'],
  transferred: ['Sent to the linked account', 'Razorpay sent it to the maker’s linked account. It may not be in their bank yet.'],
  settled: ['Settled by Razorpay', 'Razorpay marks this as settled. Only the maker can confirm that it arrived.'],
  expired: ['Payment page expired', 'This page can’t be used any more. Settle the fee the way you agreed.'],
  cancelled: ['Payment cancelled', 'This payment didn’t go ahead. Settle the fee the way you agreed.'],
  refunded: ['Refunded', 'The full amount was returned to the payer.'],
  partially_refunded: ['Partly refunded', 'Part of the amount was returned to the payer.'],
  disputed: ['In dispute', 'The payer’s bank or Razorpay is looking into it.'],
  review: ['Needs a person to check', 'Something doesn’t match. Don’t pay again until support has looked at it.'],
}
/** Used only once support has confirmed that nothing more will change. */
const finals = {
  disputed: ['Disputed, now final', 'Support confirmed that this dispute is final and was decided for the payer.'],
  partially_refunded: ['Partly refunded', 'Support confirmed that this partial refund is final.'],
} as const
function outcome(payment: PaymentRecord) {
  const final = finalOutcome(payment)
  const [name, meaning] = final ? finals[final] : states[payment.status]
  return { name, meaning, final: !!final }
}
const refund = ({ refundedFee = 0 }: PaymentRecord, { currency }: Terms) => refundedFee > 0 && money(refundedFee, currency)
const askSupport: PaymentState[] = ['refunded', 'partially_refunded', 'disputed', 'review']

type Props = { c: Collab, site: LaunchSite, view: Perspective, other: Profile | undefined }

function CheckoutDialog({ c, name, test, onClose }: { c: Collab, name: string, test: boolean, onClose: () => void }) {
  const { ask } = useStore()
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => { here.current = false }
  }, [])
  const amount = money(c.terms.fee, c.terms.currency)
  const go = async () => {
    const result = await ask(() => api.checkout(c.id, c.version))
    // This tab may belong to someone else by the time the page is ready.
    if (!here.current) return null
    if (!result.ok) return result.message
    const url = hostedCheckout(result.data.url)
    if (!url) return 'That payment address isn’t one we recognise, so we stopped. Contact support.'
    onClose()
    leaveFor(url)
    return null
  }
  return (
    <Dialog title={test ? `Test payment of ${amount} to ${name}` : `Pay ${name} ${amount}`} onClose={onClose}>
      {test && <p className="note"><b>Test mode.</b> No real money moves. Use Razorpay’s test details only.</p>}
      <p>You’ll leave Featfolk for Razorpay’s own page. Check the amount there before you pay. Your card or bank details go to Razorpay, never to us.</p>
      <p>Razorpay takes the payment and sends it to {name}’s linked account. Featfolk doesn’t guarantee the payment or when it arrives.</p>
      <p>Once you continue, don’t pay another way unless this project shows it as expired or cancelled. That way you won’t pay twice.</p>
      <Form onSubmit={go}>
        {busy => (
          <div className="row">
            <Button type="submit" look="accent" busy={busy}>Continue to Razorpay</Button>
            <Button look="quiet" disabled={busy} onClick={onClose}>Not now</Button>
          </div>
        )}
      </Form>
    </Dialog>
  )
}

/** Where a fee stands. The provider’s word and the maker’s own confirmation are always separate. */
export function FeePayment({ c, site, view, other }: Props) {
  const { act } = useStore()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const { payment } = c
  const { isMaker } = view
  if (!hasCash(c.terms.mode) || (c.stage !== 'completed' && !payment)) return null
  const name = nameOf(other)
  const test = isTestPayment(site, payment)
  // The service alone decides who may pay here.
  const pay = !!c.canCheckout && !isMaker
  const amount = money(c.terms.fee, c.terms.currency)
  const now = payment && outcome(payment)
  const refunded = payment && refund(payment, c.terms)
  const paused = c.blocked ? 'Contact is paused, so status checks are too. Support can still help.'
    : site.payments === 'off' ? 'Hosted payment is off now, so the status can’t be checked here. Support can still help.' : ''
  const check = async () => {
    setBusy(true)
    await act(() => api.refreshPayment(c.id), 'Status checked')
    setBusy(false)
  }
  return (
    <section className="fee-panel" aria-label="Fee payment">
      <h2>Fee payment</h2>
      {test && (payment || pay) && <p className="test-mark">Test mode. No real money moves.</p>}
      {payment && now && (
        <>
          <div role="status">
            <p><b>{now.name}</b></p>
            <p>{now.meaning}</p>
          </div>
          <dl className="facts">
            {refunded && <div><dt>Confirmed refund</dt><dd>{refunded}</dd></div>}
            <div><dt>Reference</dt><dd>{payment.reference}</dd></div>
            <div><dt>Last update</dt><dd>{moment(payment.updatedAt)}</dd></div>
          </dl>
          {now.final && <p className="hint">This doesn’t mark the fee as received. This payment no longer stops you closing your account.</p>}
        </>
      )}
      {!payment && !pay && (
        <>
          <p>{isMaker ? `${name} pays you the way you agreed.` : c.cashReceived ? `${name} confirmed the fee arrived.` : `Pay ${name} the way you agreed. Only they can confirm it arrived.`}</p>
          <dl className="facts"><div><dt>Agreed</dt><dd>{c.terms.payment}</dd></div></dl>
        </>
      )}
      {!payment && pay && <p>Pay on Razorpay’s own page, or the way you agreed. Don’t do both.</p>}
      {isMaker && !c.cashReceived && paymentOpen(payment) && !feeOver(payment) && <p className="hint">You can confirm the money once this payment is settled, cancelled or expired.</p>}
      <div className="row">
        {pay && (
          <Button look="accent" onClick={() => setOpen(true)}>
            {payment ? test ? 'Resume test payment' : 'Resume payment' : test ? `Make a test payment of ${amount}` : `Pay ${amount}`}
          </Button>
        )}
        {payment && <Button look="line" busy={busy} disabled={!!paused} onClick={check}>Check payment status</Button>}
        {payment && (paused || askSupport.includes(payment.status)) && <Link to="/support?topic=payment" className="btn line">Contact payment support</Link>}
      </div>
      {payment && paused && <p className="hint">{paused}</p>}
      {open && pay && <CheckoutDialog c={c} name={name} test={test} onClose={() => setOpen(false)} />}
    </section>
  )
}

/** Who is who, without suggesting that anything has been paid or handed over. */
const parties: Record<Mode, [maker: string, other: string]> = {
  paid: ['Made by', 'Payer'], mixed: ['Made by', 'Payer'], perks: ['Made by', 'Perk provided by'],
  unpaid: ['Work by', 'Work for'], gift: ['Gift recipient', 'Gift from'],
}

/** A record both people can keep. Uses full names, because it’s read away from the page. */
export function FeeRecord({ c, site, view, other, me }: Props & { me: Profile }) {
  const agreed = c.history.find(h => h.action === 'accept')
  if (!agreed) return null
  const { mode, fee, currency, payment: when, perk } = c.terms
  const theirs = other?.name ?? 'The other member'
  const [maker, payer] = view.isMaker ? [me.name, theirs] : [theirs, me.name]
  const receipt = (yes: boolean) => `${yes ? 'Confirmed' : 'Not confirmed'} by ${maker}`
  const [makerIs, otherIs] = parties[mode]
  const cash = hasCash(mode)
  const perkName = mode === 'gift' ? 'Gift' : 'Perk'
  const now = c.payment && outcome(c.payment)
  const rows: [string, string | false | undefined][] = [
    ['Project', c.title],
    ['Record', c.id],
    ['Agreed', moment(agreed.at)],
    [makerIs, maker],
    [otherIs, payer],
    ['Agreed fee', cash && `${money(fee, currency)}. ${when}`],
    ['Fee received', cash && receipt(c.cashReceived)],
    [`Agreed ${perkName.toLowerCase()}`, hasPerk(mode) && perk],
    [`${perkName} received`, hasPerk(mode) && receipt(c.perkReceived)],
    ['Provider status', now?.name],
    ['Confirmed refund', c.payment && refund(c.payment, c.terms)],
    ['Final decision', now?.final && now.meaning],
    ['Provider reference', !!c.payment && c.payment.reference],
    ['Provider update', !!c.payment && moment(c.payment.updatedAt)],
  ]
  return (
    <section className="record" aria-label={cash ? 'Fee record' : 'Project record'}>
      <h2>Record</h2>
      {c.payment && isTestPayment(site, c.payment) && <p className="test-mark">Test mode. No real money moved.</p>}
      <dl className="facts">{rows.map(([term, value]) => value && <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}</dl>
      <p className="hint">
        {mode !== 'unpaid' && `“Received” is what ${maker} told us. `}
        {c.payment && '“Provider” is what Razorpay told us. '}
        {now?.final && '“Final decision” is what support confirmed. It doesn’t mark the fee as received. '}
        This is a summary for your files. It isn’t a tax invoice{cash && ' or proof that money arrived'}.
      </p>
      <Button look="line" onClick={() => window.print()}>Print this record</Button>
    </section>
  )
}
