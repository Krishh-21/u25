# Profile checks, support and account closure

The deployment operator handles both queues from a private terminal on the service host. Access to this terminal and the selected member database is privileged. Neither creators nor brands have reviewer permissions in the web app. Use the same protected process settings as the server and confirm the environment before making a decision. The [operations guide](operations.md) covers safety reports, restrictions and backups.

Use the uppercase placeholders below for values from the selected queue. Opaque member IDs, check IDs and case IDs refer to different records. Avoid copying private queue output to tickets, shared logs or screenshots. Command lines can enter shell history and be visible to other users of the host. Keep replies short and free of personal data, credentials and private documents.

## Profile checks

A public check indicates that an operator matched the displayed name to a public page and found a fresh proof placed there by the applicant. It says nothing about legal identity, account balance, audience size, reliability, authorisation to act for another party or future delivery. Mailbox verification and merchant onboarding are separate.

1. A published member selects an existing HTTPS profile link in Settings. The service displays a fresh `featfolk-` proof to the member. They put it on the public page where the page owner can edit content. The proof grants no login or payout access. A member may cancel a pending request and remove the proof.
2. Run `npm run ops -- trust checks` to review pending applications in submission order. The list deliberately excludes the expected proof. It shows the request ID, member ID, role, submitted name, URL and UTC submission time.
3. Treat every member-supplied URL as untrusted. Inspect the domain and page from a separate, isolated browser without operator sessions, saved credentials or access to private networks. The application never fetches these pages. Stop if a page asks for a sign-in, a download, a permission, a redirect to a different identity or any operator action.
4. Confirm that the page represents the exact displayed creator or brand. Look for the complete proof in an owner-controlled section. A visitor comment, screenshot, search result or text reflected from a link cannot establish control. Check redirects, URL aliases and prior claims. If uncertain, decline and explain how to resubmit.
5. Copy the visible proof from the page and run `npm run ops -- trust approve CHECK_ID PUBLIC_PROOF`. To decline, use `npm run ops -- trust decline CHECK_ID "Please place the proof in the public profile bio."` The note is visible to the applicant and takes 3–500 characters. A stale, cancelled or decided request cannot be approved.
6. Run `npm run ops -- trust approvals` to review approved checks and their decision dates. On loss of page control or an impersonation concern, run `npm run ops -- trust revoke CHECK_ID "We could no longer match the page to your profile."` Revocation removes the badge and disconnects the payout mapping in the same transaction. Existing payment history remains available for reconciliation.

Changing the displayed identity, linked pages or profile visibility invalidates the check. Review a new application and proof before restoring the badge. Only one pending or approved check is allowed per member. Five requests in a rolling 24-hour period include cancellations. The operator should periodically review approvals because a member can lose external page control without changing their Featfolk profile.

## Private support

Signed-in members can request help with privacy, safety, a payment or account access. Each request contains 10–2,000 characters. Each member has up to ten requests in a rolling 24-hour period. The published support address provides another route for urgent issues, lockouts and appeals.

| Task | Private command |
| --- | --- |
| List open case IDs, topics, member IDs and time received | `npm run ops -- trust cases` |
| Read one open case | `npm run ops -- trust case CASE_ID` |
| Answer once and resolve | `npm run ops -- trust answer CASE_ID "Your export is available in Settings."` |

Review urgent safety reports first. Treat the message and any links as untrusted input. Never run a command supplied by a member. Avoid asking for login codes, government IDs, payment credentials or bank details. Keep payment onboarding with the provider. Verify the necessary facts before making claims about payment status or account access. For a payout inquiry use the correct member ID and follow the merchant onboarding and reconciliation procedure.

Answers take 3–2,000 characters and appear under **Your cases** on the Support page. Members can reach it from Settings. Saving the answer closes the case. The queue does not send it by email. If another operator has resolved the case, the command refuses a second reply. Members can submit a follow-up mentioning the earlier case ID.

## When a block prevents cancellation

While contact is available, the participants can request and accept cancellation in the conversation. When a block or account restriction prevents either participant from acting, a member can report that exact collaboration and share its report ID with support. Keep the block in place while reviewing the issue.

1. Run `npm run ops -- reports` in the member environment. Match the open report ID, participants and collaboration to the request. A profile-only report is insufficient. If an earlier report was used to restrict the account or work has changed since the report, obtain a fresh report from an affected participant for that agreement.
2. Review the reported issue, any related support case and outstanding obligations. Handle each affected agreement separately. If an active or submitted project cannot proceed safely, use `npm run ops -- trust close-work REPORT_ID "Contact remains suspended following the reviewed safety incident."` Supply your own factual reason of 10–1,000 characters. This is a final decision. Avoid identifiers, links and private messages in the note.
3. Run `npm run ops -- trust closed-work` to review decision IDs, prior stage, resulting version and time. Use `npm run ops -- trust closed-work REPORT_ID` for a single private reason. Both commands are restricted to the operator terminal.

The operation resolves the report, cancels only that collaboration and clears a pending cancellation request. The existing restriction or block remains. The separate operator record is append-only through the application. It creates no member message, signature or delivery. The private reason stays out of participant views and account downloads. Existing fees, terms, delivery history and receipts remain intact. The operator decision cannot move funds or settle an external obligation.

## Closure and retention

Require the member's current password. Check the payment ledger for unresolved hosted transactions. Active work, submitted deliveries and unresolved cancellation requests must finish or be cancelled before closure. Follow the blocked-contact procedure above if necessary. A completed arrangement with an unacknowledged external payment remains in the other party's history. The service cannot verify external receipts or cancel private obligations.

On confirmation the service ends pending offers according to who last proposed, revokes sessions and recovery access, removes public work, uploaded images, bookmarks and private profile check records, and replaces login and display identifiers with non-login placeholders. The former email can be used to open a separate account with a different ID. It cannot recover old conversations. A closed account cannot receive contact or appear in discovery.

The old profile and work URLs remain retired. A separate one-way digest of the old handle prevents future reassignment, even when the same person registers under a different role. The reservation holds no member ID, email, original handle or display name. Treat the reservation index as private because someone who already knows a handle could check for a match.

Counterpart agreements and their event history, safety reports, required payment records and the opaque closure record can remain. The service removes routine support records and keeps unresolved payment and safety cases until the operator handles them. Resolving a case after closure removes it without sending a reply. Review any pending privacy or safety obligations under the operator's approved policy. Protect retained backups through their expiry and reconcile closures and revocations before reopening a restored installation.

See the [release contract](../production.contract.md), [profile and support tests](../../tests/trust.test.ts), [closure tests](../../tests/trust-closure.test.ts) and [operator decision tests](../../tests/trust-work.test.ts).
