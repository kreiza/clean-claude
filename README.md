# housekeeper

Make AI coding agents write code the way a senior engineer on *your* project would: the framework's real idioms, the right layers, and reuse of what already exists.

Works with Claude Code, Codex, Cursor, Gemini CLI and Copilot. Pairs with [superpowers](https://github.com/obra/superpowers).

> **Measured, not promised.** In a blind A/B benchmark on 5 open-source repos (Python, Go and TypeScript, from small apps to a 300k-line platform), an AI reviewer preferred the agent's changes with housekeeper in **22 of 30** pairs, and without it in 6. housekeeper never lost on reuse and added no new lint warnings. On a FastAPI feature, the plain agent put database queries in the route handler in every run; with housekeeper, none did. Hidden tests passed at about the same rate either way, at roughly 1.6× the cost per task.

## Highlights

- **Rules become checks.** "Routers never touch the database" becomes a lint rule that fails on commit, for every agent and every human.
- **Skills for judgement.** Short, step-by-step skills cover what a linter can't: is this abstraction earned, does this helper already exist?
- **Fits the project, not a textbook.** Guidance is stacked per domain (backend, frontend, game, embedded…), per technology (FastAPI, Spring, React…) and per business area (billing, auth…). Your project's conventions always win.
- **Safeguards for risky code.** Changes to billing, auth, migrations or deploys get a focused AI review and your approval, once per plan. Your own review docs (`docs/billing.md`, `security.md`) become the review checklist.
- **Audit mode.** Finds the code agents write without judgement (logic in routers, duplicates, comment noise) and writes a safe, step-by-step improvement plan.
- **Stays current.** No pack for your stack or version? The agent researches the official docs once and commits the result. A weekly check flags packs that fall behind new releases.

## Why

I built a billing platform (FastAPI and Postgres) with an agent. All the logic ended up in router files. It used no `Depends()` and had no repository layer, and comments were everywhere. It broke no textbook principle. The agent just ignored the stack's idioms and the project's structure.

Most "clean code" skills recite SOLID tables the model already knows, enforce nothing, and never say when *not* to apply a principle. housekeeper is built around the project and the stack, and it enforces what it can.

## Install

**Claude Code**

```
/plugin marketplace add kreiza/housekeeper
/plugin install housekeeper@housekeeper
```

**Codex, Cursor, Gemini CLI, Copilot**

```bash
npx skills add kreiza/housekeeper -a codex   # or -a cursor, -a gemini, -a copilot
```

Flags differ between `skills` CLI versions; check `npx skills --help`. Requires Node 18 or newer. No npm dependencies.

## Updating

**Claude Code:** pull the new release, then restart Claude Code.

```
/plugin marketplace update housekeeper
/plugin update housekeeper@housekeeper
```

**Other agents:** `npx skills update`.

**Your repos:** each set-up repo keeps its own copy of the scripts and packs in `.housekeeper/`, so CI and teammates work without the plugin. Updating the plugin doesn't change those copies. When they're out of date, the agent tells you at session start; re-run setup (*"set up housekeeper"*) to review and approve each change. See [CHANGELOG.md](CHANGELOG.md) for what changed.

## How it works

1. **Set up:** tell your agent *"set up housekeeper"*. It detects your stack, domain and sensitive areas, then shows you one proposal: layers, packs, checks and safeguards. Nothing is written until you approve.
2. **Code as usual.** The agent follows the project's layers and idioms and searches for code to reuse before writing new code. Checks run on commit, and they fail only on *new* violations, so existing messy repos aren't blocked.
3. **Touch billing?** The agent stops, reviews the plan against the billing checklist, and asks you to approve it once for that plan.
4. **Clean up:** say *"audit this codebase"* for a ranked improvement plan. It never edits code on its own.

Setup writes `AGENTS.md` (read by every major agent), `.housekeeper/` (packs, checks and safeguards, committed so CI and teammates get them), and optionally a pre-commit hook.

## What's inside

**Skills**
- **clean-init**: detects the project, proposes the setup and writes it after approval.
- **clean-work**: everyday coding discipline: reuse first, respect layers, run checks.
- **clean-audit**: finds bad code and writes an improvement plan.
- **clean-safeguard**: AI review plus your approval for sensitive areas.
- **clean-research**: researches best practices for an unknown stack or version.
- **using-housekeeper**: routes the agent to the right skill.

**Packs (37)**
- **Domains:** backend service, frontend app, library/SDK, CLI tool, data pipeline, game, embedded.
- **Languages:** Python, TypeScript/JS, Go, Java, Kotlin, Rust, C#.
- **Frameworks and data:** FastAPI, Django, Flask, Express, NestJS, Spring Boot, ASP.NET Core, Go HTTP, React, Next.js, Vue, SQLAlchemy, Pydantic, Prisma, JPA/Hibernate, EF Core, PostgreSQL.
- **Sensitive areas:** billing, auth, migrations, deploy, personal data.

Version ranges for each pack are in [docs/coverage.md](docs/coverage.md).

## Working with superpowers

housekeeper doesn't compete with superpowers' planning. It feeds it the project's rules through `AGENTS.md` and its skills, so superpowers' plans follow your layers and reuse map. Audit plans are handed to superpowers to carry out.

## Agent support

| Agent | Support |
|---|---|
| Claude Code | Full: skills, hooks that enforce safeguards, tested |
| Codex, Cursor, Gemini CLI, Copilot | Skills, `AGENTS.md` and checks. Safeguards are instructions, not enforced |
| Others reading `SKILL.md` or `AGENTS.md` | Best effort |

## Docs

- [Safeguards and approval](docs/safeguards.md): how approval works, what's protected, known limits.
- [Coverage and freshness](docs/coverage.md): pack versions and how packs are kept current.
- [Pack format](docs/pack-format.md): how to write or fix a pack.

## Contributing

Packs are short Markdown files. The best contributions are packs for stacks you know well. See [docs/pack-format.md](docs/pack-format.md), then run:

```bash
npm test && npm run check-packs && npm run check-skills
```

## Status

Version 1.0. The with/without benchmark, with its harness, tasks and every run, is in [`bench/`](bench/README.md); the latest results are in [`bench/results/REPORT.md`](bench/results/REPORT.md).

## License

MIT
