# Featfolk 2.0

A creator and brand collaboration marketplace for India and international work. Publish a portfolio, find a partner, agree on the exchange, deliver work and record what each person received.

**Release status** · Prepared for a single host. The website has no public deployment. Live email needs an operator and verified sender. Hosted INR payments are disabled until explicitly configured. Start with [local checks and launch dependencies](docs/engineering/verification.md) and the [deployment guide](docs/engineering/deploy.md).

## Open the app locally

The release archive includes the production web bundle. Use Node.js **24.24.0** with npm. Windows users can run [Start Featfolk.cmd](Start%20Featfolk.cmd) after extracting the entire folder. For a source checkout or manual start, use a new terminal in the project root.

```powershell
npm ci
npm run build
npm start
```

Open [the local app](http://127.0.0.1:4173/). Stop it with Ctrl+C. Use `npm run dev` for live editing. Local practice also works on Node 24.11 and later in that release line. The production runtime enforces a patched SQLite build.

| What to try | Command | Data and services |
| --- | --- | --- |
| Explore both sides | `npm start` | Local fictional accounts and offers, saved on this computer. |
| Rehearse verified accounts | `npm run rehearse` | Empty, temporary marketplace with an in-terminal inbox. No external mail or payment requests. |
| Try empty local profiles | `FEATFOLK_DEMO=0` with `npm start` | Separate local pilot store. No email checks or hosted payment provider. |
| Everything on one local site | `npm run youtube` or [Connect YouTube.cmd](Connect%20YouTube.cmd) | Sample accounts that practise, plus your own accounts with real YouTube, on port 4176. Uses your own free Google client. See [social setup](docs/engineering/social.md). |
| Prepare to host later | [Deployment checklist](docs/engineering/deploy.md) | One protected site with a dedicated persistent disk, secure cookies, real mail and optional hosted checkout. |

### Try verified signup and recovery

1. Run `npm run rehearse` in an interactive terminal, or double-click [Rehearse Featfolk.cmd](Rehearse%20Featfolk.cmd). Open [the rehearsal](http://127.0.0.1:4174/).
2. Choose a creator or brand account and use a made-up address such as `maker@example.test`. Press **Email me a code**. Enter the same address in the terminal and press Enter. It shows the eight-digit code once. Finish registration with a practice password of at least 15 characters. Use an entirely separate browser profile for the second role.
3. Publish a profile. In Settings, try downloading your data, generating a recovery code or submitting a profile check. Test a private support case. Real operator decisions require a persistent installation. Log out before trying either recovery method.
4. Type `exit` in the terminal to stop and discard this session. The inbox accepts only `@example.test` addresses. Rehearsal uses loopback HTTP, so use invented details only.

### Try both sides in five minutes

1. Open [Creator login](http://127.0.0.1:4173/creator/login) in a regular window and select **Tara Mehta**. In a different browser profile or a private window, open [Brand login](http://127.0.0.1:4173/brand/login) and select **Goodform Studio**. Ordinary tabs share a session.
2. In Tara’s workspace, open **A rooftop lookbook**. Counter the ₹22,000 offer, keeping the outfits as a perk. On the brand side, review the history and accept the latest version. Switching windows refreshes the inbox.
3. Send a message, download the date and submit an HTTPS work link as Tara. Ask for a change as Goodform, then approve the revised work. Confirm the fee and perk separately as Tara. Each person can review the other.
4. Try the [creator directory](http://127.0.0.1:4173/creators) to invite a peer, [brands](http://127.0.0.1:4173/brands) to request a product, or [briefs](http://127.0.0.1:4173/briefs) to apply or recruit. A gift carries no content obligation.
5. Create a new [creator](http://127.0.0.1:4173/creator/signup) or [brand](http://127.0.0.1:4173/brand/signup) account. Publish a portfolio, edit links and rates, save a recovery code in Settings, then test hiding the listing or pausing direct offers.
6. Use the menu to follow a project through **Bookings**, **Wallet** and **Notifications**. The wallet is a record of what members agreed and confirmed. Featfolk holds no money, and notifications appear only while the site is open.

**Practice data.** The default local demo database contains eight fictional creators, six fictional brands, eight briefs and three conversations. Sample accounts are shared with anyone using the same installation. Use practice details only. Sample changes persist across restarts. To start a new sample set, stop the process and set `$env:FEATFOLK_DB='data/another-demo.sqlite'` in PowerShell before starting again. The [photography record](docs/creative/photography.md) lists all 26 original generated assets and prompts.

### Keep a separate empty pilot

In a fresh PowerShell window after building the app, select member mode. A different port lets you run a second instance alongside the demonstration. Local demo and member modes use separate session cookies, so you can explore both in the same browser. To play two roles within one mode, use separate browser profiles.

```powershell
$env:FEATFOLK_DEMO='0'
$env:PORT='4175'
npm start
```

Open [the empty app](http://127.0.0.1:4175/). The default member database is separate from the sample database. The application rejects a database previously assigned to the other mode. Accounts begin as private drafts and need explicit publication. A blank directory is expected until members join and publish.

## What works

| Area | Behaviour |
| --- | --- |
| Discovery | Public profiles and work links, brand pages, searchable briefs, city, craft, language, remote, availability, compensation and currency-specific fee filters. Share URLs with public link previews. |
| Creator workspace | Editable portfolio, rates, links and languages. Publish peer calls, pitch brands, apply to briefs and make direct invitations to peers. |
| Brand workspace | Business profile and website, creator shortlists, public campaigns, direct invitations, applicant review, shortlisting and closing intake. |
| Offers | Cash, barter, cash plus a perk, unpaid collaboration, or a gift. Agree on direction, timing, usage, required posts, credits and revisions. Each counter preserves earlier terms. |
| Delivery | Private project timeline, messages after acceptance, link delivery, revision requests, approval, mutual cancellation, receipt confirmations, printable records, calendar downloads and reviews tied to completed projects. |
| Working together | Reasons a creator fits a brief, applicant comparison and shared answers, private campaigns with a planning budget, draft notes on a photo or a video time, post figures, reviews opened together, good-habit signals and repeat offers. |
| Accounts | Separate creator and brand entry, persistent sessions, password change, optional one-use recovery codes, a private JSON export, visibility controls, blocking and reporting. |
| Operations | Operator-only case handling, report review, reversible restrictions, aggregate counts, backup and restore checks, upload cleanup and provider reconciliation. |

The interface is in English, with Hindi for the menu, offers and project steps. INR is the default. USD, GBP, EUR, AED, CAD, AUD and SGD are available. Cash filters compare a single currency. Calendar dates are inclusive in India. Fees are stored as integer minor units. A payment or perk confirmation records a participant’s acknowledgement. A configured site can separately show hosted payment, transfer, settlement and refund status. Non-INR fees use external arrangements. A profile check confirms a public name and link. It makes no guarantee about legal identity, work ownership or performance.

## Project map

- Start with the [brief](docs/brief.md), [approved product plan](docs/featfolk.plan.md), [production plan](docs/production.plan.md) and [role and agreement flows](docs/flows.md).
- See [twelve competitors and the evidence behind the positioning](docs/research/landscape.md) and [the India launch study](docs/research/india.md).
- [ECC setup](docs/engineering/ecc.md), [AGENTS.md](AGENTS.md) and [CLAUDE.md](CLAUDE.md) document the project-local workflow. Claude handles the React interface and component tests. Codex handles research, the typed contract, server, database, media, operations and independent browser checks.
- [Shared models](shared/contracts.ts), [request methods](shared/api.ts) and [client handoff](docs/contract.md) and [release contract](docs/production.contract.md) connect the [React app](web/src) to the [Express API](server/app.ts). The API, static site and local SQLite file live in one process.
- Read the [operations guide](docs/engineering/operations.md) before handling actual member data. See the [verification record](docs/engineering/verification.md) for tested versions, results and limitations.

## Verify and package

The full suite needs development dependencies, OpenSSL for isolated HTTPS certificates and the pinned Playwright browsers. Windows tests also recognize the OpenSSL that ships with Git for Windows.

```powershell
npm ci
npx playwright install chromium firefox webkit
npm run check
npm run test:engines
npm run evidence
```

`npm run check` builds the site, checks types and lint, measures coverage, runs Chromium journeys and rehearses a release with isolated storage. It also runs `npm run test:catalog`, which checks public visibility and refresh behaviour with 1,000 disposable profiles. `npm run test:engines` covers Chromium, Firefox and WebKit. `npm run evidence` refreshes the [public screen evidence](docs/engineering/rendered-evidence.json). With Caddy on the path, `npm run test:proxy` checks a real local TLS proxy. Run these commands independently.

The archive includes [third-party notices](dist/third-party-licenses.md). To check a clean extraction without a build tool, run `npm ci --omit=dev --ignore-scripts` followed by `npm run test:release`. To build a new package after the checks pass, use [the packaging script](scripts/package.ps1) in PowerShell. It includes selected sources, tests, ECC guides, public evidence and built assets. Secrets, databases, user uploads, private test captures and dependencies stay out of the archive.

```powershell
.\scripts\package.ps1
.\scripts\package.ps1 -VerifyOnly
```

The first command writes a versioned archive and SHA-256 receipt under `release/`. It refuses to overwrite a release. The second checks the receipt and compares every archived file against the current source or build output.
