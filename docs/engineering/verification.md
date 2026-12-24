# Featfolk 2.0.0 release checks

**22 December 2026 · Local acceptance passed.** The release is prepared for a single host with a persistent disk. Hosting remains deferred. No real account data, outbound mail, live payment, public DNS record or public certificate was used in these checks. The [deployment checklist](deploy.md) covers the decisions and external tests still required.

The [project workflow](ecc.md) follows the pinned ECC guides. Claude implemented the React interface and component tests. Codex implemented the server, shared contract, storage, media, operations and independent browser checks. The [production plan](../production.plan.md) and [contract](../production.contract.md) define the scope.

## 2.4.0 · Unsent text, phone buttons, first steps and faster photos

Checked locally on 23 December 2026.

| Check | Observed result |
| --- | --- |
| Build, types, lint, formatting, release rehearsal, directory test | Passed. |
| Vitest and V8 coverage | **953 passed** in 70 files. 96.29% statements, 93.25% branches, 96.04% functions, 97.67% lines. |
| Browser journeys | **45 passed** in each of Chromium, Firefox and WebKit. The WebKit test browser on Windows draws the record crate without perspective, so its depth is unchecked in Safari. All were run again after the join tickets were added. One WebKit journey about cancelled sign-in failed on a busy computer in that run, and was then repeated alone. |
| The six fixes | [The journeys](../../tests/e2e/polish.spec.ts) cover leaving, logging out and Escape with text typed, buttons in reach at 390 CSS pixels, setup through to the first steps, the order of a brief, and keyboard focus on four pages. |

Time until the largest photo, at 1.6 Mbps, 150 ms delay and a processor slowed four times:

| Page | 2.3.0 | 2.4.0 |
| --- | --- | --- |
| Landing | 4.3 s | 2.4 to 2.6 s |
| Creators | 4.6 s | 2.3 to 2.7 s |
| Profile | 4.0 s | 2.1 to 2.2 s |

The aim was 2.5 s, so landing and creators are at the edge of it. The first paint moved from about 1.65 s to about 2.2 s on those two pages, because photos now share the connection with the code.

**Not verified:** a real phone on a real network, and Safari itself. Unsent text is protected by a warning. It is not stored.

## 2.3.0 · Campaigns, drafts, results and Hindi

Checked locally on 23 December 2026.

| Check | Observed result |
| --- | --- |
| Build, types, lint, formatting | Passed. |
| Vitest and V8 coverage | **927 passed** in 66 files. 96.27% statements, 93.09% branches, 96.05% functions, 97.68% lines. |
| Browser journeys | **37 passed** in each of Chromium, Firefox and WebKit, without retries. |
| Release rehearsal, directory test | Passed. |
| New screens | [The journeys](../../tests/e2e/teamwork.spec.ts) run a campaign from applicants to post figures with two members, check the layouts from 320 to 1440 CSS pixels with axe, and open an offer in Hindi. |

**Not verified:** the Hindi has not been read by a native speaker, no real YouTube channel supplied post figures, and no real alert email was sent. Payments are not held by Featfolk and WhatsApp alerts are not built.

Screenshots showed that the large footer name broke onto a second line for signed-in members. It was sized to the window and ignored the side menu added in 2.2.0. It now follows its own space, and a journey checks it.

## 2.2.0 · Bookings, wallet, notifications and casting calls

Checked locally on 22 December 2026. Google and Instagram replies were simulated here too.

| Check | Observed result |
| --- | --- |
| Build, types, lint, formatting, release rehearsal, directory test | Passed. |
| Vitest and V8 coverage | **886 passed** in 64 files. 96.26% statements, 93.14% branches, 96.28% functions, 97.74% lines. |
| Browser journeys | **35 passed** in each of Chromium, Firefox and WebKit, without retries. |
| Member sections | [The journeys](../../tests/e2e/member-tools.spec.ts) follow an accepted offer into both members' bookings, wallet and notifications, and check the pages from 320 to 1440 CSS pixels. |

An earlier full run found two faults. With reduced motion on, a resize could leave the header 28 px too wide for a moment, because the rule gave every property a 0.01 ms transition. Transitions are now off in that mode.

One WebKit journey also stayed on Messages after Bookings and Wallet were clicked. It did not recur in 32 repeats of the journey, so **the cause is not confirmed**. A slow first download of the page code would look the same, so the menu pages now load shortly after sign-in. A test opens Bookings and Wallet with further downloads blocked.

## 2.1.0 · Instagram and YouTube connections

Checked locally on 22 December 2026, after the 2.0.0 checks below. **No real Google or Meta account was contacted.** Provider replies were simulated, so the first live sign-in still has to be tried with the owner's keys. See [social setup](social.md).

| Check | Observed result |
| --- | --- |
| Build, types, lint, release rehearsal, directory test | Passed. |
| Vitest and V8 coverage | **861 passed** in 62 files. 96.13% statements, 93.46% branches, 96.04% functions, 97.65% lines. |
| Browser journeys | **32 passed** in each of Chromium, Firefox and WebKit, without retries. |
| YouTube on this computer | [The local journey](../../tests/e2e/social-local.spec.ts) keeps its session through a simulated Google page over plain HTTP on `localhost`, in all three engines. The same site then lets a sample account practise. [API checks](../../tests/social-local.test.ts) confirm that a member is never simulated and that made-up links stay hidden from members and guests. |
| Trial package | The packager verified 397 files. The extracted copy started and served the connection screens. It was not published as a release, and was built before the sample accounts and real YouTube shared one local site. |

The release layout check first failed because Chromium sometimes dropped the stylesheet. The cause was the self-signed certificate of the test proxy. A bare HTTPS page without Featfolk code lost it in 159 of 600 loads, and in none of 600 once the browser accepted the certificate up front. The Chromium release journeys now do that.

One full Firefox run and one WebKit run stopped with Playwright's inconsistent options error, because a shared helper set browser options that each test file already sets. The duplicate was removed and all three engines then passed in full.

## Results

| Check | Observed result |
| --- | --- |
| `npm run check` | Passed the production build, TypeScript strict checks, lint, coverage, Chromium journeys, release rehearsal and directory test. |
| Vitest | **592 passed** in 47 files, with zero skipped or failed. |
| V8 coverage | **96.07% statements**, **93.82% branches**, **95.4% functions**, **97.65% lines**. The minimum is 80% in each category. |
| `npm run test:engines` | **75 passed** in 9.5 minutes. The same 25 scenarios ran in Chromium, Firefox and WebKit. Retries were disabled. The Chromium pass in the main check is counted once. |
| Accessibility and layouts | Automated axe WCAG 2.0 and 2.1 A and AA checks reported no violations in the exercised views. Tested phone, tablet and laptop layouts from 320 to 1440 CSS pixels, with keyboard input, focus return, reduced motion and orientation changes. |
| `npm run evidence` | The ECC validator accepted [20 captures and their observations](rendered-evidence.json). The screens were inspected visually, including the [empty site](screens/new-site.png), [creator signup](screens/signup.png), [brand recovery at 320px](screens/recovery.png) and [support](screens/support.png). |
| Install and handoff | Clean Windows and Linux builds reproduced all 53 web files byte for byte. Both Windows shortcuts worked. The ZIP has 351 files, including 26 original WebP assets and the 20 screen captures. The packaging script verifies each file against the release inputs. |
| Runtime and proxy | A local Caddy 2.11.9 reverse proxy served HTTPS, signup and a secure session. The production entry point also ran in an isolated Linux x64 guest as UID 1000. |
| Dependencies and archive | npm audit reported zero known vulnerabilities in the full and runtime-only dependency trees at the time of testing. The ZIP passed CRC, path, duplicate-name, local documentation link and common credential-pattern checks. |

Windows verification used Node 24.24.0, SQLite 3.54.1, npm 11.6.2, Vite 8.4.5, TypeScript 5.9.3, ESLint 10.17.0, Vitest 5.1.2 and Playwright 1.66.1. Browser builds were Chromium 161.0.8219.4 headless shell, Firefox 162.0.1 and WebKit 27.2. Some browser workers printed a terminal colour setting warning. V8 coverage measures the in-process server, shared library and web client. Playwright runs and separate command processes do not add to that coverage.

## What was exercised

- **From discovery to delivery.** [Discovery tests](../../tests/e2e/entry.spec.ts) check portfolios, image uploads, rates, availability, shortlists and empty results. [Collaboration journeys](../../tests/e2e/collaborate.spec.ts) cover a mixed offer through revisions, approval, two receipts and review, a no-obligation gift and a creator-to-creator request. [New member journeys](../../tests/e2e/members.spec.ts) include agreeing on SGD 325.50 between a Singapore brand and a Chennai creator and downloading the due date.
- **Identity and privacy.** [Local HTTPS journeys](../../tests/e2e/release.spec.ts) use isolated mail delivery, role-specific signup, password reset, a second device, a policy update, a private support case and account closure. [Onboarding checks](../../tests/onboarding.test.ts) cover saving one portfolio item twice, keeping older work and refusing stale edits after publication. [Profile checks and closure](../../tests/trust-closure.test.ts) protect unfinished agreements and separate a retired profile from a new registration.
- **Accessible layouts.** [Public and member layouts](../../tests/e2e/layout.spec.ts) include forms, filters, a private workspace and a counteroffer. [Release layouts](../../tests/e2e/launch-layout.spec.ts) cover both signup and recovery paths, long contact text, policy and support pages, settings and the closure dialog. The small-screen checks include page width, control size and overlap. The motion check waits for the resize to settle.
- **Hosted checkout.** A fictional creator submitted proof for an operator review. A separate brand agreed to ₹8,000 and approved delivery. The payment simulator opened once, an untrusted return query left the fee open, provider confirmation marked settlement and the maker separately acknowledged receipt. Both the [provider adapter](../../tests/payments.provider.test.ts) and [checkout state machine](../../tests/payments.checkout.test.ts) were tested with controlled responses, including failure, transfer, refund and dispute cases. See [activation requirements](payments.md).
- **Visibility and refresh.** The [directory check](../../tests/catalog-smoke.ts) created 1,000 disposable profiles with 500 public and 500 private. The guest response contained the 500 public profiles in 278,130 bytes. All 100 unchanged requests returned HTTP 304 without a response body. A second connection hid one profile and the next read returned 499. This checks correctness for one dataset. Capacity and latency need measurements on the chosen host.
- **Recovery and shutdown.** [Storage tests](../../tests/backup.test.ts) cover validation, mode isolation, transient record removal, interrupted writes and exclusive publication. The [release rehearsal](../../tests/release-smoke.ts) verifies signup, private records across a restart and access after restoring a backup. The [shutdown check](../../tests/shutdown.test.ts) preserves a payment result when the requesting browser disconnects. Read [backup procedures](backups.md) before operating a real installation.
- **Operator interface.** Fourteen direct command checks exercised missing settings and storage, first initialization, repeat initialization, a different origin, JSON output, queue counts, backup and restore. No mail key, provider key, sender or support address appeared in command output. [Operator regression tests](../../tests/moderation.test.ts) check machine-readable results and unsuccessful exit codes.

## Corrections verified during review

| Finding | Verified behaviour |
| --- | --- |
| Another tab could leave a draft or one-use code visible after an account change. | Account changes signal open tabs. A focused tab also refreshes its member state. Pending actions are bound to the original account. |
| Old profile forms and project dialogs could undo a newer decision. | Only changed profile fields are sent. An open approval keeps its original version and cannot approve a replacement delivery. |
| A narrow recovery page could overflow and a menu could lose focus in WebKit. | The 320px page and control measurements, keyboard, upload and reporting journeys pass on all three engines. |
| An operator count could still request a receipt after a final refund or dispute. | [Operator status](operations.md) and member actions use the confirmed outcome for the current payment revision. Later evidence can require review again. |
| A restored file or missing volume could be mistaken for a new site. | [Preflight](../../tests/preflight.test.ts), private file checks, explicit first initialization, origin binding and restore checks protect the selected installation. |

## Packaging and deployment checks

The [packager](../../scripts/package.ps1) includes selected source, runbooks, the locked dependency list, web bundle, public practice screens and tests. There is no Git history in this workspace. The release uses an [explicit file inventory](../../scripts/release-files.txt) and SHA-256 receipt. No member databases, local environment files, installed packages, raw browser traces or mail captures ship.

The Windows demo opened 14 practice accounts and eight briefs. All 42 demo profile, work and brief URLs returned their own sharing metadata with indexing disabled. The HTTP check of all 53 built files matched the on-disk bytes and covered all 26 distinct WebP images. The separate rehearsal opened with zero profiles and payments off, showed a test address's code once and discarded the in-memory session on exit.

The [Dockerfile](../../Dockerfile) passed Hadolint. The [Compose](../../deploy/compose.yaml) and optional [Render](../../render.yaml) configurations passed their schema checks. Docker's pattern matcher included all 127 required app inputs and excluded the test cases for local databases, keys, logs and other private inputs. [The Caddy test](../../tests/caddy-smoke.ts) used a local certificate, temporary configuration and the actual proxy executable.

The Linux rehearsal used an offline x64 QEMU guest with the Debian filesystem from the Node 24.24.0 image pinned in the Dockerfile. Its npm cache contained only public packages checked against the lockfile. The build used 335 installed packages. After releasing the temporary build volume, a separate installation used 94 runtime packages. All 53 compiled files matched the Windows build by SHA-256.

Under UID 1000 the service rejected deliberately permissive storage and insufficient free space, handled a WebP image through native Sharp, enforced the public host, passed readiness and shut down on SIGTERM. The isolated signup, restart and restore checks also passed. No Docker daemon, public TLS endpoint or managed hosting service was involved. Verify actual volume ownership, network routing and container supervision on the selected host.

## Reproduce locally

Start with the [setup instructions](../../README.md) and the pinned runtime. The browser suite needs the Playwright engines and OpenSSL. Caddy is required only for the final command. All tests select their own temporary storage.

```powershell
npm ci --ignore-scripts
npx playwright install chromium firefox webkit
npm run check
npm run test:engines
npm run evidence
npm audit --include=dev
npm audit --omit=dev
npm run test:proxy
```

To check the prebuilt release without installing developer tools, verify its checksum and run the two commands in [Prepare the release](deploy.md#prepare-the-release). Keep test accounts fictional. Never point automated tests at real member storage.

## Before the first invitation

1. Select the owner, canonical domain, monitored support address, verified mail sender and single persistent host. Review the terms, privacy, retention and complaint handling with the operator and suitable advisers.
2. Exercise the chosen installation, DNS, certificates, client address forwarding, device accessibility, real mailbox delivery, monitoring and an encrypted off-host restore. Assign owners for [private support](trust.md), reports and incidents. Automated tests do not certify accessibility, security, legal compliance or production capacity.
3. Keep hosted fees disabled until provider onboarding, Route approval, the [payment test plan](payments.md), reconciliation and an authorized live check are complete. All payment and mail results above used isolated test transports. No real funds moved.
