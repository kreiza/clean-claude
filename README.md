# clean-claude

A Claude Code plugin and cross-agent skill set that makes AI coding agents write code the way a senior engineer on *your* project would: the framework's real idioms, the right layers, and what already exists in the repo.

## Why

The author built a billing platform (Python, FastAPI, Postgres) with an agent. It ended up with all business logic in router files, no `Depends()`, no repository layer and comments everywhere. No textbook principle was "broken". The agent just didn't use the stack's idioms or the project's structure.

Existing "clean code" skills mostly recite SOLID/DRY tables the model already knows. They are generic, don't make the agent look for existing code to reuse, enforce nothing, don't say when *not* to apply a principle (so you get over-abstraction), and publish no evidence.

clean-claude's idea: **rules become checks; skills handle judgement.** Anything mechanical (routers must not import the DB session, no SQL outside repositories) becomes an automated check that runs for every agent, in a pre-commit hook or CI. Judgement calls (is this abstraction earned?) go to short skills with explicit steps.

## Four guidance layers

Guidance is composed from general to specific, as thin packs (≤150 lines each) in `.clean-claude/packs/`:

1. **Universal principles**, each with "when not to apply".
2. **Domain**: the kind of software (e.g. backend service).
3. **Technology**: language, framework, library (Python, FastAPI, SQLAlchemy, Pydantic, PostgreSQL). If there is no pack for your technology or version, `clean-research` researches current official practice once and writes a pack you commit.
4. **Business area**: billing, auth, migrations, deploy. These carry review briefs and feed the safeguards.

Project conventions always beat pack defaults.

## Install

**Claude Code** (first-class: plugin, hooks, tested):

```
/plugin marketplace add kreiza/clean-claude
/plugin install clean-claude@clean-claude
```

**Other agents** (Codex, Cursor, Gemini CLI, Copilot):

```
npx skills add kreiza/clean-claude -a codex
```

`-a <agent>` picks the target agent. Flags may differ between CLI versions; check `npx skills --help`. Off Claude Code you get the skills plus the committed `AGENTS.md` section and pre-commit/CI checks, which work everywhere.

| Tier | Agents | What you get |
|---|---|---|
| First-class | Claude Code | Plugin, hooks, safeguards enforced, tested |
| Supported | Codex, Cursor, Gemini CLI, Copilot | `SKILL.md` + `AGENTS.md` + pre-commit/CI checks; smoke-tested manually |
| Best effort | Others that read `SKILL.md` / `AGENTS.md` | Same, untested |

Requires Node ≥ 18. No npm dependencies.

## The three modes

- **Init** ("set up clean-claude"): `clean-init` detects your technologies, domain and business areas, then **proposes** a profile, packs, checks and safeguards. Nothing is written until you approve. Existing instruction files, configs and customised packs are never overwritten without a diff and your approval. On an existing repo it records a baseline of current violations, so checks fail only on *new* ones. It writes `.clean-claude/` and a short `AGENTS.md` section, and generates no application code.
- **Work** (normal coding): `clean-work` loads the profile, searches for code to reuse, applies the layers and idioms, and runs `run-checks`. If superpowers is present, clean-claude doesn't plan on its own; it feeds constraints into superpowers' plans.
- **Audit** ("audit this codebase"): `clean-audit` finds layer violations, unused framework idioms, duplication, over/under-abstraction and comment noise, and writes a ranked, behaviour-preserving plan. It never edits code; executing the plan is a separate approved step.

## Where checks run

`node .clean-claude/bin/cli.mjs run-checks` runs every check. `clean-init` asks where it should run:

- **Pre-commit hook**: the default when the repo uses the [pre-commit](https://pre-commit.com) framework (a local hook entry in `.pre-commit-config.yaml`). Without it, init offers a plain `.git/hooks/pre-commit`, which isn't committed, so each clone installs it again.
- **CI**: add that one command to any pipeline (GitHub Actions, GitLab, Jenkins or another). clean-claude doesn't write pipeline files. It needs Node ≥ 18 plus the project's tools.
- Both, or neither.

Skills: `using-clean-claude` (router), `clean-init`, `clean-work`, `clean-audit`, `clean-safeguard`, `clean-research`.

## How approval works

Sensitive areas (billing, auth, migrations, deploy…) are listed in `.clean-claude/safeguards.json`.

1. The agent edits a file in a sensitive area. On Claude Code the hook **denies** the edit and points to `clean-safeguard`.
2. `clean-safeguard` runs a focused AI review against the area's brief and shows you the result.
3. You approve the plan scope. The agent runs `approve --plan <file> --areas <ids>`, which raises a native permission prompt you must accept.
4. Approval is **once per plan**. Edits inside the approved areas proceed without stopping. A sensitive area outside the scope triggers a new review and approval.
5. An approval covers its areas until `approve --clear`, a new session start, or 24h, whichever comes first. Resuming, clearing or compacting a session keeps it.

In a sensitive area, once the plan's scope is approved, no second stop. If an approved plan already lists the area and its review, that approval counts.

Edits to the protection files (`.clean-claude/safeguards.json`, `.clean-claude/checks.json`, `.clean-claude/bin/`, `.clean-claude/packs/`, `.clean-claude/baselines/`), `ratchet --update` baseline updates, and `git commit`/`git push` with `--no-verify` (or `git commit -n`) always prompt you, regardless of any approval.

## Contributing packs

Packs are small Markdown files with front matter. Format and rules: [docs/pack-format.md](docs/pack-format.md). Validate with:

```
npm run check-packs
npm run check-skills
npm test
```

## Coverage

37 packs ship today. Technologies with no pack, or with a version outside a pack's range, go through `clean-research`. Ratchet checks read three output formats: plain lines, SARIF and ESLint JSON. Outdated tech packs are flagged by the weekly check described in [Keeping packs current](#keeping-packs-current).

| Layer | Packs |
|---|---|
| Universal | `principles` |
| Domain | `backend-service`, `cli-tool`, `data-pipeline`, `frontend-app`, `game`, `library-sdk`, `systems-embedded` |
| Area | `auth`, `billing`, `deploy`, `migrations`, `personal-data` |

Technology packs, with the versions each covers:

| Pack | Versions |
|---|---|
| `python` | >=3.10 |
| `typescript` | >=5.0 <8 |
| `go` | >=1.22 |
| `java` | >=17 |
| `kotlin` | >=2.0 <3 |
| `rust` | >=1.85 |
| `csharp` | .NET >=8 <12 |
| `fastapi` | >=0.100 <1.0 |
| `django` | >=5.2 <7 |
| `flask` | >=3.0 <4 |
| `express` | >=4.17 <6 |
| `nestjs` | >=10.0 <13 |
| `spring-boot` | 3.x \|\| 4.x |
| `aspnet-core` | >=8 <12 |
| `go-http` | >=5 <6 |
| `react` | >=18.2 <20 |
| `nextjs` | >=15.0 <17 |
| `vue` | >=3.4 <4 |
| `sqlalchemy` | >=2.0 <3.0 |
| `pydantic` | >=2.0 <3.0 |
| `prisma` | >=6.0 <8 |
| `jpa-hibernate` | 6.x \|\| 7.x |
| `ef-core` | >=8 <12 |
| `postgresql` | >=13 |

## Keeping packs current

Every technology pack records `upstream` (the registry or endoflife.date entry that tracks its releases) and `checked` (the date someone last verified it against the upstream docs). `npm run check-freshness` looks up the latest stable release of each and prints one line per pack:

- `OK`: the pack's `versions` covers the latest release and `checked` is under 180 days old.
- `OUTDATED`: the latest stable release is outside `versions`.
- `STALE`: `checked` is older than 180 days (`--max-age <days>` to change).
- `ERROR`: the registry lookup failed.

A weekly GitHub Action (`.github/workflows/pack-freshness.yml`) runs the same check and keeps one open issue labelled `pack-freshness` listing the OUTDATED and STALE packs, plus any packs whose registry lookup failed (ERROR) in the same run. When lookups fail but nothing is OUTDATED or STALE, or the check crashes, the run fails without opening an issue.

To refresh a pack:

1. Re-verify it against the official docs and release notes for the current stable release.
2. Update the content and `versions`. Don't just widen the range: check that the idioms still hold for the new release.
3. Bump `checked` to today, then run `npm run check-packs`, `npm test` and `npm run check-freshness`.

## Limits

- Bash enforcement is a best-effort substring heuristic. A determined model can bypass it with variable expansion or by writing and running a script. Checks and human review are the backstop.
- The hook doesn't cover MCP filesystem tools.
- A pre-commit hook can be skipped with `git commit --no-verify`. On Claude Code the hook asks you before an agent does that; elsewhere it relies on review (or on also running the checks in CI).
- Off Claude Code, safeguards and approvals are instructions plus pre-commit/CI checks, not enforced.
- Approvals live locally in `.clean-claude/.state/` (gitignored) and expire after 24h.
- Planned for the next release: CI-side safeguard checks for non-Claude agents (flagging PRs that touch sensitive areas, or generating CODEOWNERS).

## Benchmark: coming

There are no published measurements yet. A benchmark of agent output with and without clean-claude is planned after the first release.

## License

MIT
