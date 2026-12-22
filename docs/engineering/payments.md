# Hosted INR fees and operator procedures

Hosting and provider activation are separate launch tasks. Keep `FEATFOLK_PAYMENTS=off` until a responsible operator can monitor payments, respond to disputes and reconcile exceptions. External fee arrangements and non-cash offers work with checkout disabled.

## Before allowing a hosted payment

1. Confirm business eligibility, service availability, live Route approval and the applicable charges directly with Razorpay. [Route eligibility and activation](https://razorpay.com/docs/payments/route) depend on the merchant. Settle the responsibilities for processor fees, taxes, chargebacks, payouts, support and record retention before collection.
2. Prepare a separate staging database and Razorpay test account. Set `FEATFOLK_PAYMENTS=test`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and a distinct `RAZORPAY_WEBHOOK_SECRET` in server-side secret storage. The key ID must match the selected mode. Avoid shell history, source control, browser settings and client build variables. A database with linked accounts or payment history belongs to one payment mode. Keep that database tied to the same provider merchant through key rotation.
3. Configure a public HTTPS **POST** endpoint at `/api/v1/webhooks/razorpay` on this site's origin. Accept JSON with original bytes, no compression, up to 128 KiB. Preserve both `X-Razorpay-Signature` and `X-Razorpay-Event-Id`. Exclude this path and its headers from request capture. Check [Razorpay's verification and retry guidance](https://razorpay.com/docs/webhooks/validate-test).
4. Subscribe to [payment link events](https://razorpay.com/docs/webhooks/payment-links) for paid, partial, expired and cancelled links, plus `order.paid`, `payment.captured`, [processed and failed transfers](https://razorpay.com/docs/webhooks/route), [refunds](https://razorpay.com/docs/webhooks/refunds) created, processed and failed, and every [dispute lifecycle event](https://razorpay.com/docs/webhooks/disputes) available for this account. Check delivery failures in the Dashboard. Allow provider retries and follow up on missed events after outages or secret rotation. Only the currently configured secret is accepted.
5. Verify the actual test-mode journey below before onboarding real members. For an approved production account use a separate member database, live credentials, live webhook endpoint, `FEATFOLK_PAYMENTS=live` and `FEATFOLK_ROUTE_ACTIVE=1`. The flag records operator confirmation. It cannot activate Route at the provider.

## Enrol a creator

Use a private operator terminal with the intended deployment settings and database. Confirm the support case belongs to the creator, their public name and profile link have an approved check, and they control the correct provider account. Complete the provider's onboarding outside Featfolk. Do not collect bank details, identity documents, access credentials or verification codes in support messages.

Use the member ID from the reviewed case, linked account ID beginning with `acc_` and its Route product configuration ID beginning with `acc_prd_`. Substitute the uppercase placeholders in these commands.

```text
npm run ops -- payments link MEMBER ACCOUNT PRODUCT
npm run ops -- payments unlink MEMBER
```

Only run the command for the intended action. The app rechecks [the provider product configuration](https://razorpay.com/docs/api/payments/route/fetch-product-config) at linking and before starting or resuming checkout. A profile check identifies control of published work. The operator still has to match the person to the actual payout account. Material profile changes, a revoked check, a restriction or closure disconnect the payout destination. **Unlinking, blocking or disabling checkout cannot recall a previously issued URL.** Immediately inspect the attention queue and cancel affected open links at the provider.

## How a payment works

Only the paying party can open checkout for a completed, unblocked paid or mixed agreement with an eligible creator. Hosted fees begin at ₹1 per [the standard link requirements](https://razorpay.com/docs/api/payments/payment-links/create-standard). Eight currencies remain available by external agreement. A maker's existing cash acknowledgement prevents checkout.

- Featfolk reserves one stable reference per agreement, in integer paise. [The hosted payment link](https://razorpay.com/docs/api/payments/payment-links/transfer-payments) requests one transfer for the full agreed fee to the linked account. The app adds no commission. Verify processor charges, available balance and the actual net settlement with the provider.
- The request disables partial payments and reminders, omits customer details and asks for expiry in one hour. Checkout URLs are returned only to an authorized payer and never persisted by Featfolk. A copied URL can still be used outside the app. Keep it private.
- The configured HTTPS origin provides a GET return at `/api/v1/payments/return/REFERENCE`. This brings the signed-in payer back to the agreement. Incoming query parameters have no authority to change financial state. Exclude the return path and query string from access logs, analytics and error capture.
- A browser return cannot confirm payment. Signed webhooks identify the affected record, and authenticated provider reads verify [the link](https://razorpay.com/docs/api/payments/payment-links/fetch-id-standard), [payment](https://razorpay.com/docs/api/payments/fetch-with-id), [payment transfer](https://razorpay.com/docs/api/payments/route/fetch-transfers-payment) or [order transfer](https://razorpay.com/docs/api/payments/route/fetch-transfer-order) and destination. Repeated or delayed notifications cannot create an additional link. Only identifiers, digests and reconciliation facts are retained from these events.
- Capture means the provider confirmed payment. Transfer means a processed transfer to the linked account. Settlement requires the provider's settled transfer status. The maker separately acknowledges receipt. That acknowledgement remains part of the agreement history even after a later refund or dispute. Printable fee records do not replace tax invoices.
- The app cannot initiate refunds, reverse transfers, contest disputes or send discretionary payouts. Handle these through authorized provider channels, then reconcile. Verify both sides of a refund, including reversal or recovery of the transfer.

## Operate and recover

Inspect the queue after any block, restriction, unlink or failed delivery and during normal settlement review. Review outstanding payments against the provider dashboard by reference. Customer support can request the transaction reference without requesting checkout links. A platform-wide settlement event alone does not identify a specific fee, so refresh unresolved records even when webhooks appear healthy.

| Command after `npm run ops -- payments` | Effect |
| --- | --- |
| `list` | List references, mode, status and last local change time. |
| `attention` | Show unresolved transactions, including links older than an hour and links affected by changed eligibility. |
| `sync REFERENCE` | Pull current provider facts. A missing local link ID uses [lookup by reference](https://razorpay.com/docs/api/payments/payment-links/fetch-all-standard). |
| `cancel REFERENCE` | Request [cancellation](https://razorpay.com/docs/api/payments/payment-links/cancel-standard) of an open link. This changes the provider record. Confirm the returned status, then sync again. |
| `verify REFERENCE` | Recheck an exception after investigating it. Only provider evidence can lift a discrepancy or dispute hold. |

- **Creating or processing** may follow a network interruption. Sync the same reference. Avoid making a second link or asking the payer to pay externally while the first attempt is uncertain.
- **Open and no longer eligible** requires prompt cancellation. If the API fails, locate and cancel directly in the provider Dashboard. Confirm cancellation or expiry before any external payment. A cancelled or expired reference is never replaced by this app.
- **Captured or transferred** requires a follow-up until settlement or an explained outcome. Confirm exact amount, currency, destination, transfer and settlement. Escalate any mismatch, reversal or stalled transfer.
- **Review** holds ambiguous or inconsistent records, including a pending refund. Check the original profile, agreement, account and provider records before verification. A refund is confirmed only when the [processed refund entries](https://razorpay.com/docs/api/refunds/fetch-multiple-refund-payment) match the total on that payment. Collections at the 1,000-record safety limit require provider review.
- **Disputed** requires prompt attention to the [provider case and response deadline](https://razorpay.com/docs/api/disputes). A win or a closed case with zero deduction requires independent confirmation. A lost case stays visible even when account closure is later allowed.

Use the following exceptional procedures only after reconciling against the correct merchant dashboard, recording the decision in the private support case and checking for competing payments.

1. For a never-issued reservation, wait at least 24 hours. Confirm there is no link, order, payment, transfer or debit. Run `npm run ops -- payments confirm-missing REFERENCE dashboard-checked` only then. It requires an active original product and a successful empty provider lookup. It retires the local reservation as cancelled.
2. For a final partial refund or confirmed dispute loss, resolve all outstanding obligations and check the final provider records. Run `npm run ops -- payments confirm-outcome REFERENCE dashboard-checked` to record that final decision for this revision. This lifts the payment hold on account closure, stops the outstanding fee reminder and removes the fee from the operator's pending receipt count. It preserves the payment status and never confirms receipt. New dispute or refund evidence reopens review.

If payments must be disabled, first reconcile or cancel outstanding links and review provider access. Switching checkout off stops this site's provider calls and webhook acceptance. Keep monitoring the Dashboard. After restoring a backup, keep member writes closed until every provider event and payment since the backup has been reconciled. A database backup cannot roll back a provider transfer. Investigate missing agreements or records before accepting more work.

## Staging acceptance

The repository tests use isolated SQLite stores and mocked outbound HTTP. They do not certify external activation or delivery. On a configured test site, use separate maker and payer accounts, approve a test creator, complete an INR agreement and open checkout. Confirm a second visit resumes the same reference. Complete a provider test payment and inspect the actual destination, captured amount, processed transfer and available settlement evidence. Check that only the maker can acknowledge receipt. Re-deliver a signed event, test cancellation on a separate agreement, confirm an ineligible payer is denied and exercise provider-supported refund and dispute scenarios. Check for redacted logs and no provider secrets in snapshots or downloaded account data. Some [dispute events](https://razorpay.com/docs/payments/disputes/test-integration) are available only in live mode. Record any untested scenario and assign a launch operator to verify it.
