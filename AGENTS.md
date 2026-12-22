# Featfolk development

This workspace uses the [ECC](https://github.com/affaan-m/ecc/tree/2cf567c031dc11b42375b90924b6bbeed6bed43e) planning, implementation and verification workflow. The selected upstream guides are local so future work can start without a plugin or a personal installation. The [project guide](docs/engineering/ecc.md) describes the split and provenance.

## Responsibilities

- Claude handles product UI, interaction design, styling, animation and React tests in web/. See [CLAUDE.md](CLAUDE.md).
- Codex handles product research, architecture, shared contracts, API, database, seed media and data, infrastructure, independent review and end-to-end tests.
- Respect the user’s current role assignments. Keep public work original and grounded in the [brief](docs/brief.md).

## Start with the user journey

Read [the approved plan](docs/featfolk.plan.md), [flows](docs/flows.md) and [contract](docs/contract.md). Confirm which member initiates and which one may decide. For substantial new work, use the [planner](.agents/ecc/agents/planner.md) and [architect](.agents/ecc/agents/architect.md) guidance and extend the plan before changing code.

1. Read the relevant [ECC skills](.agents/skills) as needed and apply [common](.agents/ecc/rules/common) and [TypeScript](.agents/ecc/rules/typescript) guidance. Use [contract-first](.agents/skills/contract-first/SKILL.md) at the shared boundary.
2. Start with a failing scenario, then implement, run it and refactor. Follow the [TDD workflow](.agents/skills/tdd-workflow/SKILL.md). Use a local isolated database for every test journey.
3. Review authorization, private data, input handling, rate limits and media with the [security guidance](.agents/skills/security-review/SKILL.md). Check changes with the [reviewer guidance](.agents/ecc/agents/code-reviewer.md).
4. Run the [verification loop](.agents/skills/verification-loop/SKILL.md) with the project scripts. Run npm run check from the root. Minimum 80% on lines, statements, functions and branches. Browser tests use their own local data. Record remaining failures and unverified external integrations.

Do not put personal data, database files, credentials or captured messages in fixtures or screenshots. Demo access is local. No business account has administrator access to another member’s private history.
