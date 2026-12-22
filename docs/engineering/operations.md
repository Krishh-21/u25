# Running Featfolk

[Try the app](../../README.md) · [Prepare a host](deploy.md) · [Restore a backup](backups.md) · [Manage cases](trust.md) · [Reconcile payments](payments.md)

## Choose the right site

The public web app has no administrator account. Operator actions run from a private terminal with filesystem access. A brand has the same privacy boundary as any member. Authorize individual operators, protect terminal history and keep change records outside the web app. Never paste private reports, passwords, member exports, provider keys or mail codes into a shared transcript.

| Mode | Scope |
| --- | --- |
| Local demo | `npm start` defaults to fictional shared accounts on `127.0.0.1:4173` with `data/local-demo.sqlite`. Use made-up details. |
| Interactive rehearsal | `npm run rehearse` on port 4174 uses a temporary in-memory store and an inbox for `@example.test`. It cannot accept operator commands or contact real providers. |
| Local empty pilot | `FEATFOLK_DEMO=0` outside production defaults to `data/members.sqlite`. Recovery uses a saved code. Avoid real member information. |
| Protected site | Requires a single canonical HTTPS origin and the [production configuration](deploy.md). No samples or development listener. A previously bound store requires the expected origin for writable operations. |

`FEATFOLK_DB` selects the file. Relative paths resolve from the project root only in local mode. Use an absolute private path for deployment and backups. The server reads process variables. The local launcher is for practice. Keep database files, journals, mail settings, uploaded media and reports out of the web root and build context.

## Daily operator routine

1. Check `/healthz` for liveness and `/readyz` for readiness. Readiness returns 503 during shutdown or when the database, schema or space check fails. Alert well before the hard floor of 64 MiB free. Allow room for growth, journals and multiple copies of the database.
2. Check `status` and the private queues. Assign an owner to each open report, profile check, complaint and payment exception. Escalate safety issues promptly. Do not ask a member to contact someone they have blocked.
3. Check the latest successful encrypted off-host backup and the date of the last successful restore drill. An application disk copy is a first step. Track deletion and retention deadlines outside the app.
4. Investigate recurring 5xx responses, requests taking at least 2.5 seconds and failed mail counts. The app logs an opaque request ID, status and duration for slow and failed requests. Find the ID in `X-Request-Id`. Limit access to service logs and avoid enabling request body, full URL, query, forwarded header or email content logging. Set error and latency alerts at the chosen host.

## Operator commands

Use the same private settings as the intended site. Replace `npm run ops --` with `node server/ops.ts` in the image or a supervised runtime. For Compose, prefix that command with `docker compose -f deploy/compose.yaml exec -T app` in the configured project. Run `init` only for a confirmed new site, as described in [deployment](deploy.md).

For scripts, invoke `node server/ops.ts` directly to avoid npm's terminal banner. The `preflight`, `check`, `status` and `stats` commands write JSON to standard output. Check the exit code first. Failures can write plain text to standard error. Commands that confirm a change such as `init` use a human-readable message. If migrating an earlier monitor that read the printed object from `check`, switch it to a JSON parser. Limit monitoring to aggregate health signals and keep private case data out of logs.

| Command | Purpose |
| --- | --- |
| `npm run ops -- preflight` | Validate production settings, bundle entry points, access, disk space and site binding without starting the app. |
| `npm run ops -- check` | Inspect schema, stored mode, SQLite integrity and foreign keys. Print record counts. This can be run on an older database without upgrading it. |
| `npm run ops -- status` | Report mail backlog and failures, open cases, profile checks, reports and payment review counts. |
| `npm run ops -- backup` | Make a scrubbed, checked snapshot in a private sibling `backups/` directory. Use [the restore command](backups.md) to prepare a fresh database. |
| `npm run ops -- trust cases` | List open member cases. Read, answer or escalate per [the support guide](trust.md). |
| `npm run ops -- trust checks` | Review pending name and link checks. Never approve using a member-supplied screenshot alone. |
| `npm run ops -- payments attention` | Inspect unresolved hosted transactions and links that may need action. See [payment procedures](payments.md) before issuing a provider command. |
| `npm run ops -- stats` | Output aggregate creator and brand counts, opportunities, open reports, restrictions and a project funnel. |
| `npm run ops -- reports` | Read the private unresolved queue. Treat member statements as untrusted and sensitive. |
| `npm run ops -- resolve <report-id>` | Close a reviewed report without restricting the account. Replace the placeholder with the actual identifier. |
| `npm run ops -- restrict <report-id>` | After human review, close that open report, end the subject's sessions, unpublish their profile and freeze contact. Sample identities are excluded. |
| `npm run ops -- restrictions` | List current restrictions, handles, report IDs and dates. |
| `npm run ops -- reinstate <report-id>` | Restore access and lift that contact restriction. The member must explicitly publish again. Independent member blocks stay in force. |
| `npm run ops -- cleanup` | Delete uploads older than seven days that are unused by any avatar, portfolio or brief. Run after a backup. Hidden profiles and closed briefs still retain referenced images. |

Review evidence before making an enforcement decision. Provide a human contact and appeals process before inviting a community. A report records the complaint. A member's Block action stops new interaction immediately regardless of report status. Neither removes prior project history. Public work remains visible to signed-out visitors while published.

### Understand the counts

Activity is grouped by peer or brand, direct or brief, and current compensation mode. A proposal counts once. The other participant's first event counts as a response. A withdrawal by the original sender does not count as an answer. An acceptance remains counted after cancellation.

Completed cash agreements without a receipt acknowledgement are counted separately. A full refund removes the fee from this count. A partial refund or dispute also leaves this count when an operator records a final decision for the current payment revision. A later change in provider evidence requires another review. The payment review count in `status` follows the same rules as `payments attention`, including stale links.

Counts are lifetime totals in that database. Demo counts include fictional content. The application does not record page views, so these counts cannot establish view-to-proposal conversion. Keep low-volume aggregates private.

## Delivery and recovery

The mail worker runs in the web process. Verify the Resend domain, sender, account limits, service logs and provider delivery events if mail is late. A generic request response cannot prove an address exists or that delivery succeeded. Codes expire after ten minutes and allow five guesses. Issuance has an address and purpose limit of one per minute and five per hour, plus IP limits and a site quota of 500 requests per hour. Give the member time to request a fresh code and check spam folders. A worker failure requires operator follow-up. Do not read a code back to a member, request their password or change an unverified email on a verbal claim.

Password resets revoke earlier sessions. Email reset retires saved recovery codes. Saved-code reset issues a new code once. Verify the earlier password before allowing a pilot member to prove control of their original mailbox. The short-lived migration grant is bound to the browser. Check [data retention and account closure](trust.md) before handling deletion requests.

## Operating limits

- One process owns the service. It uses SQLite, stores normalized images in the database and returns a full catalog on a changed snapshot. Conditional requests avoid resending an unchanged catalog. A signed-in tab checks every 20 seconds and on focus. Account notifications between tabs contain only a refresh instruction.
- JPEG, PNG and WebP uploads are limited to 5 MiB and 32 megapixels. They become a still WebP of at most 1600 × 1600. The stored allowance is 100 MiB per member. Only referenced public work is available to visitors. Hiding cannot recall copies a third party has already saved.
- An exported account contains private information. A downloaded calendar file records a single all-day deadline. It cannot follow later project edits. A printable agreement record describes decisions and receipts. Obtain tax documents separately.
- Checkout is optional. Avoid alternate payment while a hosted attempt is still open. A captured fee, transfer, settlement and maker acknowledgement are different facts. Follow up on discrepancies in the provider dashboard. The operator handles refunds and disputes through authorized provider channels.
- The application provides queue and command support. It does not supply staff, a backup destination, external alerting or a recovery guarantee. Choose an operator, assign response times, rehearse recovery and review retention before admitting members. Reassess pagination, storage, shared rate limiting and migration to managed SQL before increasing the instance count.
