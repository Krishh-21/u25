# ECC project guide

The baseline is [Affaan Mustafa’s ECC v2.2.3 at 2cf567c](https://github.com/affaan-m/ecc/tree/2cf567c031dc11b42375b90924b6bbeed6bed43e). The selected skills, role descriptions and rules are distributed under the [upstream MIT licence](../../.agents/ECC-LICENSE). This is a project-local subset. It installs no global hooks, credential helpers, additional MCP servers or outside services.

## Selection

| Work | Installed guidance | Project artifact |
| --- | --- | --- |
| Understand the product | market-research, competitive-platform-analysis, benchmark-methodology, competitive-report-structure | [Position](../brief.md), [comparison](../research/landscape.md), [India notes](../research/india.md) |
| Plan and agree | ECC planner, architect and planning confirmation | [Release plan](../featfolk.plan.md), [journeys](../flows.md) |
| Share a boundary | contract-first, api-design, backend-patterns | [Models](../../shared/contracts.ts), [transport](../../shared/api.ts), [handoff](../contract.md) |
| Design and implement | frontend-design-direction, frontend-patterns, motion-foundations, frontend-a11y | [Web client](../../web/src) |
| Build with tests | tdd-workflow, e2e-testing | [Server and browser tests](../../tests), [React tests](../../web/src/test) |
| Check and release | security-review, verification-loop | [Verification record](verification.md) |

The 15 skill directories are in [.agents/skills](../../.agents/skills). Nine [role guides](../../.agents/ecc/agents) and the [common and TypeScript rules](../../.agents/ecc/rules) are stored alongside them. The upstream models named in generic role files are subordinate to the project owner's explicit Claude frontend and Codex remainder split. These guides can be read directly in either host. Installation did not change this machine's global agent configuration.

## How the process was used

1. The folder had no application or Git history. Research and an independent planning pass preceded code. The owner chose India with international support, delegated naming and approved the full web plan. No existing repository was available for Git checkpoints.
2. ECC was used as a working process. The selected skills were installed from the pinned GitHub revision and all 17 files in those skill directories were compared with the upstream Git blobs. The reference application was used only for understanding the category.
3. The first test runs for deal rules, the typed client and the multi-account journeys failed before their providers existed. Tests then drove the API and the Claude-owned web client. Independent review surfaced privacy, proxy and database-mode concerns. Dedicated regression cases were added before those fixes.
4. The local scripts use the locked npm dependency tree. The full build check includes the bundle, type checks, lint, coverage and isolated Playwright journeys. The verification record distinguishes results from planned checks.
5. The [production plan](../production.plan.md) and [extension to the shared contract](../production.contract.md) set the next acceptance criteria. Claude implemented the member-facing flows and React tests. Codex built the server and operator commands, then checked the delivered UI against disposable HTTPS sites.
6. Reviews covered payment outcomes, access across accounts and tabs, signup and recovery, storage, shutdown and operator procedures. Follow-up tests include late payment results, a stale approval after revised work, retrying a portfolio save and a 320px recovery page. See [release evidence](verification.md) and the [operator guide](operations.md).
7. The [packager](../../scripts/package.ps1) uses an explicit file inventory and verifies the archived bytes. The [deployment guide](deploy.md) separates repeatable local checks from activation with a domain, mail sender, monitored support contact and optional payment provider.
