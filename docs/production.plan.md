# Featfolk production release plan

The owner wants a deployable release now and hosting later. Preserve the [pilot journeys](flows.md), existing work, role ownership and local rehearsal. Public launch, spending, opening provider accounts, sending real mail and moving funds are outside this build. Templates take operator details, support contact and origin from the deployment. No fictitious endorsement, real contact or demo access may appear in production.

## User and system requirements

A creator or brand can prove control of an email address, recover without a saved code, understand privacy and terms, and request review or erasure. A reviewer can check who controls a portfolio or brand with private evidence and a dated, reversible decision. Only the paying partner can start checkout for eligible approved work. The maker can view the transfer status and acknowledge receipt. No person is automatically trusted because an address or a payment exists.

## Architecture decision · one persistent instance

Keep the React client and Express API on one origin. The trusted operator controls the host, DNS, TLS, credentials, backups and escalation. A single process and SQLite transactions retain consistency across agreements, mail intent, account closure and checkout. Use one persistent filesystem with the database outside served directories. No horizontal scaling or ephemeral volumes. A brief restart during an upgrade is acceptable. Move to managed SQL, shared rate limits and object storage before replicas. Use a patched Node 24 runtime with a safe SQLite build. Pin the deployment runtime. Keep member and demo stores incompatible.

- Server-only provider adapters receive fixed production endpoints and credentials. Local test doubles have no external access. Transactional mail uses Resend. Checkout uses hosted Razorpay Payment Links with a Route transfer to an operator-bound merchant. Route availability and provider approval are external dependencies. No platform custody promise, unapproved collections, simulated payouts or storing card/bank data.
- [Shared contracts](../shared/contracts.ts) and [client](../shared/api.ts) are authoritative in this single TypeScript build. Extend the client handoff and add transport tests before implementation. Claude owns all web UI and component tests. Codex owns the rest.
- Separate member permissions from operator-only commands. Persistent attempts, generic responses, validated input, redacted telemetry, no raw codes in storage or URLs, per-user abuse limits, restricted snapshots and a signed provider webhook protect these flows.

## Delivery order and checks

1. **Ownership and recovery**, high risk. Write failing tests for the typed client and email requests. Add a schema upgrade, mail outbox and expiring, purpose-bound proofs in server/people and server/db. Verify before committing production credentials, prompt existing members for secure migration, retire previous credentials on reset and notify the member. Test wrong roles, failures, expiry, reuse and parallel redemption.
2. **Trust and control**, high risk. Add versioned terms, privacy, adult attestation and support. Private profile checks need proof and an operator decision. Invalidate stale checks and payout eligibility on material identity changes. Add a closure flow with fresh password proof, protections for unresolved agreements and payment records, removal of public work and preservation of counterpart records. Cover both roles, private data and stale sessions.
3. **Collect a fee**, high risk. Attach an approved Route account only through the operator. A payer can start one hosted checkout for a completed, unblocked INR fee. Store and reconcile authoritative provider facts, including transfers, reversals, disputes and refunds. Manual acknowledgements stay separate. Reject duplicate, mismatched, unsigned, stale and out-of-order changes. Keep the other seven currencies available for external settlement. Provide a printable fee record.
4. **Operate and recover**, high risk. Add startup preflight, a documented guarded first initialization, private connection settings, log redaction, request IDs, probe endpoints, bounded shutdown, version-aware polling, rate limits and secure backup/restore. Test the previous schema, the wrong database mode, interrupted upgrades and revocation of secrets on the backup. Supply a container and single-instance deployment configuration. Test without altering any real installation.
5. **Release**, depends on 1–4. Exercise the full UI against isolated servers including a local mail sink and payment simulator. Obtain code and security reviews, fix actionable issues, run npm run check, all three browser engines, rendered evidence, dependency and release checks and a clean extraction. Record coverage with a minimum of 80% for each dimension. Preserve the previous package. Document production smoke tests, rollback, operator training, provider activation and outstanding deployment checks.

## Review follow-up

Test the boundaries that remain after normal requests finish. A disconnected payer may still have a provider decision in flight. Finish recording it before closing storage. Require the protected site configuration before writable operator commands, refuse exposed POSIX member files and verify index and foreign key definitions during backup. Restrict both deployment and handoff to files on the release list. Exercise a local, disposable mail rehearsal that exits cleanly and cannot contact a provider.

Give the eventual operator a read-only preflight command. Before starting a server or initializing a database, inspect the built files, private path, available disk space, binding and provider mode. Report only actionable configuration status and never echo credentials. Exercise a new volume, a protected volume, a mismatched site and incomplete assets.

Exercise the public directory with a disposable mix of 500 listed profiles and 500 private drafts. Verify that unchanged requests receive no body, and that a separate operator connection hiding a profile invalidates the old snapshot. Record the response size as an illustration of the single-host design, without extrapolating to live capacity.

## Acceptance boundary

A passing release must be reproducible without client credentials. It must fail safely on missing production inputs. Member work should survive a restart, and the test site must never touch the owner's live database. The release report distinguishes local evidence from an actual internet deployment, human verification, merchant onboarding, real delivery and legal sign-off. The [pilot roadmap](featfolk.plan.md) includes future product experiments such as monetization and multi-seat teams, which require separate market decisions.
