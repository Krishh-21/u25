# Featfolk 2.0 deployment guide

**Hosting is deferred.** This package has no real contact details, DNS configuration, payment routes or mail credentials. No subscription is needed to explore it locally. Follow [the quick start](../../README.md) for sample accounts or a disposable inbox. Read [verification](verification.md) for what was exercised locally.

## Decisions before public access

- **Owner and site.** Confirm the right to use the working name Featfolk. Supply the public operator name, the final canonical HTTPS origin and a monitored support inbox. Choose a host and data location. Decide who can access private data, attend to reports, reconcile fees and restore a backup.
- **Member protections.** Review the rendered terms, privacy notice, 18+ rule, retention periods, data requests, takedowns, complaints and financial responsibilities with appropriate advisers. Review [the India notes](../research/india.md). Set a unique policy version for the approved copy. Change it again after material changes so existing members are prompted.
- **Transactional email.** Verify a sending domain in Resend and arrange bounce handling, abuse monitoring, sending limits and a private sending key. The sender setting takes a bare email address. Test verification, password reset and security notices using a mailbox controlled by the operator on staging. Never include passwords or codes in support tickets. See [domain setup](https://resend.com/docs/dashboard/domains/introduction), [send email](https://resend.com/docs/api-reference/emails/send-email) and [idempotency](https://resend.com/docs/dashboard/emails/idempotency-keys).
- **Payments.** Start with `FEATFOLK_PAYMENTS=off`. The marketplace still supports explicit external fee arrangements and non-cash work. For hosted INR collection, follow the separate [merchant and test-mode procedure](payments.md). Test funds and live funds need separate databases. Until approved and rehearsed, leave provider credentials out.
- **Recovery.** Agree on retention, acceptable data loss and time to recover. Ensure the operator can make encrypted off-host copies and demonstrate a restore. A snapshot on the application disk alone is insufficient.

## Prepare the release

Check the ZIP before extracting into a new private folder. From the directory containing the ZIP and its adjacent receipt, run the following in PowerShell. A matching receipt checks for corruption. If the files changed hands, compare the result with the original sender through a separate trusted channel.

```powershell
$archive = 'featfolk-2.0.0.zip'
$expected = ((Get-Content -LiteralPath "$archive.sha256" -Raw) -split '\s+')[0]
$actual = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash
if ($expected -notmatch '^[a-fA-F0-9]{64}$' -or $actual -ne $expected) { throw 'Check the release source.' }
$actual
```

Open a terminal in the extracted folder. For a source build, use `npm ci` and `npm run check` first with the test browsers installed. For a prebuilt package use the following minimal check.

```powershell
npm ci --omit=dev --ignore-scripts
npm run test:release
```

Use the pinned [Node.js 24.24.0](https://nodejs.org/en/blog/release/v24.24.0) with its bundled SQLite, or the pinned [Dockerfile](../../Dockerfile). Production enforces Node 24.15 or later within the 24 line and SQLite 3.51.3 or later. Review [SQLite WAL fixes](https://www.sqlite.org/wal.html#the_wal_reset_bug) before changing the runtime. The app uses one Node process, a local persistent filesystem with locking and hard links, and one authoritative SQLite database. Keep the instance count at one. Avoid serverless functions, ephemeral disks and shared network filesystems. Budget for media, journals and multiple staged copies.

## Supply runtime settings

Copy [the blank template](../../.env.production.example) outside the repository on the host, or use equivalent supervised environment variables. Keep values out of build arguments, client settings, logs and version control. Restrict access to the service and its operators. The app reads the process environment. Use **one** isolated environment per site and separate credentials for staging.

| Setting | What to provide |
| --- | --- |
| `NODE_ENV`, `FEATFOLK_DEMO` | `production` and `0`. Development and sample access are disabled. |
| `PUBLIC_ORIGIN` | Final HTTPS origin with host only. The database remembers the chosen origin. Do not initialize on a temporary URL and later switch the same database. |
| `FEATFOLK_OPERATOR`, `FEATFOLK_SUPPORT_EMAIL` | Public business name and monitored support address. These appear in the client. |
| `FEATFOLK_POLICY_VERSION` | The bundled revision is `2026-12-22.2`. Replace with a distinct approved revision when appropriate. Use at most 64 letters, digits, dots, hyphens or underscores. |
| `FEATFOLK_MAIL_FROM`, `RESEND_API_KEY` | Verified sender address and server-side provider key. |
| `FEATFOLK_MAIL_KEY` | Generate **32 random bytes** in a trusted secret manager, stored as 64 hex characters. Keep stable through restarts. Rotation invalidates outstanding email proofs. Never reuse a provider key. |
| `FEATFOLK_DB` | Absolute path to private persistent member storage. The container uses `/var/data/featfolk/members.sqlite`. On Unix the service must own its immediate directory and files. Use 0700 for that directory and 0600 for the files. Configure equivalent inherited permissions on Windows. |
| `FEATFOLK_INITIALIZE` | Default `0`. Prefer explicit `ops init` on a confirmed new volume. The first-boot override `1` is only for hosts that require boot before a console is available. Remove it right after initialization to avoid replacing missing storage. |
| `FEATFOLK_PROXY`, `PORT` | `loopback` and `4173` for a direct process behind a local proxy. Compose uses `container`. The optional Render template uses `render` and the platform port. |
| `FEATFOLK_PAYMENTS` | `off`, `test` or `live`. Only enabled modes need `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and a distinct `RAZORPAY_WEBHOOK_SECRET`. Set `FEATFOLK_ROUTE_ACTIVE=1` only after live activation is confirmed. |
| `YOUTUBE_*`, `INSTAGRAM_*`, `FEATFOLK_SOCIAL_KEY` | Optional. Leave each group out until its provider app is ready. A partly filled group stops startup. See [Instagram and YouTube setup](social.md). |

### Check before writing

Use a private shell with the intended environment on the selected machine. `node --env-file=/absolute/private/file server/ops.ts preflight` is also available for a direct install. Do not print the file in a shared terminal. A configured production environment is mandatory. The command validates settings, entry assets, access, free space and available database metadata. It makes no provider request and never initializes or migrates storage. Verify the mount itself separately.

```sh
node server/ops.ts preflight
```

| Preflight result | Action |
| --- | --- |
| `uninitialized` | Check the mounted volume and expected filename. For a first, empty installation run `node server/ops.ts init` once. On an existing site, stop and locate the original disk. |
| `upgrade-required` | Keep writes offline, take an independent verified backup, test migration on a copy and use the [upgrade procedure](#upgrading-an-existing-member-site). |
| `bound` | Confirm this is the correct site, then run `node server/ops.ts check`. |
| An error or nonzero exit | Fix configuration, permissions, assets or disk selection before proceeding. Keep all original database and journal files intact. |

## Choose a host later

### Private Linux host with Docker Compose and Caddy

The [Compose file](../../deploy/compose.yaml) builds only the selected app sources and runs as UID 1000 with a read-only root, private temporary space and one named volume. The app port is published on IPv4 loopback. Expose only the TLS proxy to the internet. Keep other workloads away from the container network. A second installation on the same Docker engine must have its own volume name, project, origin and port.

```sh
export FEATFOLK_ENV_FILE=/absolute/private/featfolk.env
docker compose -f deploy/compose.yaml build app
docker compose -f deploy/compose.yaml run --rm --no-deps app node server/ops.ts preflight
```

Only if this is a verified **new** disk with no earlier installation, run the following once.

```sh
docker compose -f deploy/compose.yaml run --rm --no-deps app node server/ops.ts init
```

For a new or existing bound disk, check the result and start the service.

```sh
docker compose -f deploy/compose.yaml run --rm --no-deps app node server/ops.ts check
docker compose -f deploy/compose.yaml up -d --no-build app
docker compose -f deploy/compose.yaml exec -T app node server/ops.ts status
```

On the same host, set `FEATFOLK_HOST` to the canonical hostname without a scheme in **Caddy's** environment. Validate and load the [Caddyfile](../../deploy/Caddyfile) with a supervised Caddy service. Arrange DNS, inbound web ports and certificate storage first. Preserve the Host header, replace untrusted forwarded headers and keep the entire app on one origin. The default upstream is `127.0.0.1:4173`. Do not log private URLs, queries, cookies, bodies or provider return parameters. See [Caddy reverse proxy defaults](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#defaults) and [Express proxy trust](https://expressjs.com/en/guide/behind-proxies.html).

### Render alternative

[render.yaml](../../render.yaml) is an optional manual [Blueprint](https://render.com/docs/blueprint-spec). It proposes one paid Standard service in Singapore, a 10 GB [persistent disk](https://render.com/docs/disks) and disabled automatic deploys. Confirm current plans, available regions, residency and pricing before applying it. Do not apply it alongside the Compose installation for the same site.

Enter the final origin and protected settings through Render. Confirm the disk is mounted at `/var/data` and writable by UID 1000. Only for a brand-new disk enter `1` for the one-boot initialization input. As soon as `/readyz` succeeds, set the input to `0` and restart. Run preflight and check from the service shell. Verify the custom domain, HTTPS, real client address handling and Host header using the external smoke checks. A platform hostname different from the configured public origin will not serve application pages. Expect a restart gap on a single attached disk.

### Direct supervised process

With the pinned runtime, production dependencies and `dist/` in place, run the preflight instructions above. Start `node server/index.ts` under a dedicated unprivileged service account with `FEATFOLK_PROXY=loopback` and a single trusted HTTPS proxy on the host. The supervisor must forward SIGTERM and allow at least 30 seconds to finish active requests. Keep the source and built site read-only to the service. Protect temporary files and the persistent disk separately.

## Upgrading an existing member site

Keep demo and live stores separate. Prefer a fresh installation for a new marketplace. Never promote a demo database. For a real earlier member installation, stop writes, preserve its original binary, settings and encrypted backup, then test the new release on a private copy. Startup makes a further, scrubbed pre-migration snapshot alongside the database. Budget space for both. Old unpublished and published profiles will require email verification before access and an explicit republish. Old sessions and recovery codes are retired.

Returning pilot members must first sign in with the correct old password. They then complete an email reset in the same browser within 15 minutes, sign in again and review current terms. Support must never ask for their password or a one-time code. Arrange a reviewed escalation process before migration. Review [backup and rollback procedures](backups.md) before reopening access.

## Confirm on the real host

- [ ] Verify HTTPS and the exact canonical host, both probes, secure cookies, headers and proxy-derived address. Requests to the direct app port from the public internet should be unavailable. Test only your own deployment.
- [ ] Confirm a first boot followed by a restart with initialization off. Verify one durable disk, expected counts and no demo entry. Check free space and an encrypted off-host restore.
- [ ] Verify email delivery and recovery with operator-controlled mailboxes, both role routes, notices, private drafts, uploads, public sharing, terms, support, export and closure.
- [ ] With two separate browser sessions, agree on work and exchange an external fee or perk record. Confirm only the maker can acknowledge receipt. For hosted checkout, complete the [provider test plan](payments.md) separately before enabling live mode.
- [ ] Assign people and alerts for availability, backup failures, delivery failures, reports and disputes. Confirm the [operating procedure](operations.md), legal review and rollback drill. Recheck after domain or provider changes.

Keep access private if any applicable check fails. Preserve the failing evidence without member secrets. A local test suite cannot validate provider onboarding, public DNS, external mail delivery or live transfer settlement.
