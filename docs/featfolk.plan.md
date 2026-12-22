# Featfolk · first web release

The [2.1 plan](social.plan.md) adds optional Instagram and YouTube checks to creator and brand accounts.

The follow-up [production release plan](production.plan.md) extends this pilot. Its controls take precedence for production installations. Hosting and public activation are deferred by the owner.

**Decision to test** — Can an early-career creator and a collaborator find each other, settle the details, and complete a project without losing track of what was promised? Start in India. Make discovery multilingual and terms currency-aware from day one. See the [brief](brief.md), [journeys](flows.md), [competitor study](research/landscape.md) and [India evidence](research/india.md).

## What people can do

| Visitor | Creator workspace | Brand workspace |
| --- | --- | --- |
| See the landing page, creator portfolios, open briefs and brand pages | Publish a portfolio with images, links, languages, city, remote availability, formats and deal preferences | Set up a company identity, website, location and categories |
| Search before registering and copy a direct link | Find other creators, propose a joint work, ask a brand for a perk, apply to a brief or post a peer call | Filter talent, save a shortlist, invite an individual, post a campaign, compare responses and close intake |
| Choose distinct creator or brand registration and login paths | Review inbound offers, negotiate and send work | Review pitches, negotiate deliverables and request changes |
| Return to a selected profile after access | Both parties see terms, messages, activity and delivery history, and can report or block | Both parties see terms, messages, activity and delivery history, and can report or block |

### The agreement is the core feature

- **Paid** specifies a positive amount, currency, payment direction and timing. **Perks** identifies the item, experience or service and how it is provided. **Mixed** requires both. **Unpaid** makes the mutual contribution or credit explicit.
- Separate a **gift with no post due** from a **barter deal with required work**. A gift cannot silently become a content obligation. No brand or creator should see a promised fee counted as paid income.
- Describe what each person contributes, who delivers, when, permitted use and duration, credit, revisions and whether public posting is required. The recipient can accept, decline or counter. Acceptance fixes a single dated version. Preserve earlier proposals.
- A brand may offer products, pay or combine the two. A creator may initiate those requests as well as suggest peer exchanges. Show a relevant India disclosure reminder beside commercial terms. No financial custody or automated endorsements.

## Build order and acceptance

| Step | Owner and files | Dependency and risk | Done when |
| --- | --- | --- | --- |
| 1. Contract and test harness | Codex • shared/, tests/, server/ | Empty workspace, medium. One typed protocol and fixtures prevent diverging clients. | Role and terms failure cases are tested first. Local data is isolated from test runs. |
| 2. Entry and discovery | Claude • web/ including component tests. Codex • server/ identity, profiles and storage | Step 1, high. Prevent role spoofing, private data leaks and unsafe uploads. | A visitor opens an actual profile, registers via either route and returns. Editing and saving survive a new session. A private profile leaves discovery. |
| 3. Direct request | Claude • request forms and inbox. Codex • negotiation state machine | Step 2, high. Validate each mode and serialize changes. | A creator pitches a brand or peer, receives a counter and accepts. Only the current recipient can accept. Stale, duplicate and unrelated actions fail. |
| 4. Opportunities | Claude • brief creation, filters and management. Codex • brief lifecycle, applications and saves | Steps 2–3, medium. Keep open applications separate from accepted work. | A brand posts a paid or perk brief. A creator applies once. The owner reviews the proposal and closes intake. A creator can post a peer call. |
| 5. Work and safety | Claude • private project space. Codex • events, permissions, reports, blocks | Step 3, high. Prevent unsolicited chat and retain a record. | A participant submits work, gets feedback and completes it. Gift receipt needs no work link. Blocking ends interaction. |
| 6. Release checks | Codex • tests/, docs/ and independent reviews. Claude • frontend fixes | Steps 1–5, high. Simulate fresh and returning users. | Build, strict types, lint, unit, API, browser and security review pass. Measure ECC's 80% coverage goal and report gaps. Check touch, keyboard, reduced motion and local restart. |

## Interface and motion

The public experience is a photographic creator directory with a confident editorial landing page. Pair warm light surfaces with ink typography, a high-contrast accent, a distinctive “feat.” credit treatment and real work samples. The first screen should make browsing and joining obvious. Keep the workspace calmer, with limits and next actions next to the fields they affect. Use short profile reveals, selection feedback and purposeful transitions. The record crate on the landing page turns by itself, at the owner's request, and can be stopped. No other autoplay wall, fake counters or invented testimonials. Provide static equivalents. Test at 360, 390, 768 and 1440 CSS pixels.

## Implementation and scope

One TypeScript project. A React/Vite client and a same-origin Express API use a shared contract. SQLite provides persistent local transactions. One process serves the built application. Keep data, uploads, secrets and runtime logs out of version control. Use schema validation, bound SQL, slow password hashing, expiring server-side sessions, request origin checks, upload normalization and role checks. The folder was empty at intake, so there were no existing naming, error, logging, storage or test conventions to mirror.

**Pilot boundaries.** Fictional sample accounts make both sides explorable locally. No live money transfers, tax calculations, escrow, identity or social verification, guaranteed reach, organic reviews, legal sign-off, brand outreach or public launch. Display these boundaries where they affect decisions. The initial English UI supports multilingual discovery and selected international currencies. It does not perform FX conversion.

## After the pilot

1. **Trust before growth.** Add verified email and a recovery path for people without a saved code, business identity checks, opt-in social metrics with source and freshness, moderation operations with response targets and appeals, abuse reporting triage, privacy requests, and a review of India-specific consent and tax obligations. Add payment reminders and invoice export before integrating a regulated provider.
2. **Proof from completed work.** Test credits both parties approve, a reusable shareable case study, post-completion feedback with dispute handling, repeat invitations, revision-aware rights expiry and reminders. Compare recommendations based on work, language and recent availability with simple filters. Preserve member control.
3. **Scale only with evidence.** Team accounts, saved searches, creator teams, localized UI, scheduled calls, affiliate attribution and campaign reporting. Move to managed PostgreSQL and object storage once a multi-instance deployment is needed. Pilot paid brand seats before considering fees on small creator deals.

## Release refinements after the first walkthrough

The first end-to-end pass exposed several practical gaps worth closing inside the web build. These are implementation decisions for the requested full product. They require no external service or contact list.

1. **Recover access.** A member can create a one-use recovery code after checking their password. On either role's login page, a valid saved code plus email and role lets its owner set a new password. Replace a used code, revoke all sessions and require normal sign-in. A standard password change invalidates previous codes. Test concurrent redemption, privacy, mode restrictions and rate limits. Email verification and external notifications still need an operator and a provider.
2. **Keep records.** Add a private, password-confirmed download of the member's profile, briefs, saves, blocks and own collaboration histories. Keep security credentials, unrelated records and other people's contact data out. Keep the print view on each agreement. For active and submitted collaborations, let either participant add an all-day project deadline to a calendar without sharing the value of the deal or private messages.
3. **Return to a sample account.** Keep the original fictional login options available even after a tester makes a sample profile private. The picker uses the original sample identity, never a private draft. The live member mode never offers demo access.
4. **Find a workable budget.** Give a brand a creator rate ceiling and a creator a minimum brief fee. Compare known prices within one currency. Avoid implying free work for an unlisted rate or treating the retail price of a perk as cash.
5. **Give operators a response to abuse.** An operator with local machine access can restrict an account after reviewing a report. Keep the decision reversible. Revoke sessions, hide its public work and keep existing partners' records readable. Support aggregate counts of proposals, responses and completions without recording reading or browsing behaviour.

Codex owns the additional API, migrations and browser tests. Claude owns the matching web flows. Complete the same release checks across all changes.

## How to tell if it works

Track a funnel from a qualified profile view or brief view to a valid request, substantive response, acceptance and completion. Segment by peer versus brand, cash versus barter versus gift versus mixed versus unpaid, city/language and new versus repeat participants. Measure time to first response, unanswered requests after seven days, declines, blocks and reports per 100 requests. Track completed collaborations per active creator over 30 days. Do not log message contents for analytics.

**First field experiment** — Recruit a small consenting cohort across a metro and a second city, in two creative niches. Have each participant try one real brief and one peer search. Ask each side independently to repeat their obligations before accepting. If they disagree, fix the proposal form. If qualified results are scarce, recruit for the missing role and city before spending on ranking. These are proposed tests, not collected results.
