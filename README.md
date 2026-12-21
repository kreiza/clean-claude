# housekeeper

**Your AI agent writes code that works. housekeeper makes it write code that belongs in your project.**

[![Release](https://img.shields.io/github/v/release/kreiza/housekeeper?label=release&color=0969da)](https://github.com/kreiza/housekeeper/releases)
[![CI](https://github.com/kreiza/housekeeper/actions/workflows/ci.yml/badge.svg)](https://github.com/kreiza/housekeeper/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/kreiza/housekeeper?color=0969da)](LICENSE)
![Node 18+](https://img.shields.io/badge/node-18%2B-0969da)
![Works with](https://img.shields.io/badge/works%20with-Claude%20Code%20·%20Codex%20·%20Cursor%20·%20Gemini%20·%20Copilot-555)

I built a billing platform with an AI agent. The tests passed, the endpoints worked, and every bit of logic lived in the router files. There were no `Depends()`, no repositories, and comments narrating nearly every line. The agent hadn't broken a single textbook principle. It had just never looked at how FastAPI, or my project, wanted things done.

housekeeper is the colleague who *has* looked. It learns your stack and your project's layout, turns the rules it can into checks that fail on commit, and keeps an eye on the code where a mistake costs money.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/benchmark-dark.svg">
    <img alt="Blind judge preferences with and without housekeeper: overall 22 to 6, reuse 16 to 0, fit 20 to 4, simplicity 17 to 2, readability 18 to 2, correctness 4 to 7, tests 5 to 8." src="assets/benchmark-light.svg" width="720">
  </picture>
  <br>
  <sub>Blind A/B on 5 open-source repos (Python, Go, TypeScript; from starter apps to a 300k-line platform), 30 pairs. Same model, same prompt.<br>
  An AI judge saw both diffs without knowing which was which. <a href="bench/results/REPORT.md">Full report</a>.</sub>
</p>

Read the bottom two rows too: housekeeper doesn't make the agent more *correct*, and plain Claude wrote slightly better tests. What it changes is where the code goes and what it reuses. It costs about 1.6× as much per task.

## Same task, same model, real output

From the benchmark. The task was "let users filter items by tag" in the [FastAPI full-stack template](https://github.com/fastapi/full-stack-fastapi-template). Both snippets are trimmed and reflowed to fit; the logic is untouched.

**Without housekeeper**, the query is built inside the route, with a comment and its own tag normalisation:

```python
@router.get("/", response_model=ItemsPublic)
def read_items(session: SessionDep, current_user: CurrentUser, skip: int = 0, limit: int = 100,
               tag: Annotated[str | None, Query(pattern=r"^[^\x00]*$")] = None) -> Any:
    filters: list[ColumnElement[bool]] = []
    if not current_user.is_superuser:
        filters.append(col(Item.owner_id) == current_user.id)
    if tag is not None:
        # Normalize the same way as stored tags
        filters.append(col(Item.tags).contains([tag.strip().lower()]))

    count = session.exec(select(func.count()).select_from(Item).where(*filters)).one()
    statement = select(Item).where(*filters).order_by(col(Item.created_at).desc()).offset(skip).limit(limit)
    items = session.exec(statement).all()
    ...
```

**With housekeeper**, the route stays a route. The query goes into `crud.py`, where the project keeps its queries, and validation goes into a `Tag` type:

```python
@router.get("/", response_model=ItemsPublic)
def read_items(session: SessionDep, current_user: CurrentUser, skip: int = 0, limit: int = 100,
               tag: Tag | None = None) -> Any:
    items, count = crud.get_items(
        session=session,
        owner_id=None if current_user.is_superuser else current_user.id,
        tag=tag, skip=skip, limit=limit,
    )
    return ItemsPublic(data=[ItemPublic.model_validate(i) for i in items], count=count)
```

Across three runs each, the plain agent added database calls to routes every time, and the housekeeper agent never did.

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

Then, in any repo, say *"set up housekeeper"*. Requires Node 18 or newer, with no npm dependencies. (`skills` CLI flags vary between versions; check `npx skills --help`.)

## How it works

**It starts with a proposal, not a lecture.** Say *"set up housekeeper"* and the agent reads your repo: the stack and its versions, how the code is layered, and where the money and passwords live. It comes back with one proposal: your layers, the packs for your stack, the checks it wants to run and the areas it wants to guard. Nothing is written until you say yes. If your project does something unusual on purpose, that becomes the rule. If it does something unusual by accident, that's written down as debt, not as a convention to copy.

**Then you just work.** Before writing anything, the agent looks for code that already does it. New code goes in the layer it belongs to, using the framework's real idioms. Checks run on commit, but only *new* violations fail, so a messy repo isn't blocked on day one. It just stops getting messier. When the work is done, the agent updates the project profile in the same change (new shared helpers, new folders, upgraded dependencies), so the next task starts from a map that's still true.

**Touch billing, and it stops to ask.** Changes to sensitive areas (billing, auth, migrations, deploys, personal data) get a focused AI review against that area's checklist, then your approval, once per plan. If you already have `docs/billing.md` or `security.md`, those become the checklist. In Claude Code a hook enforces this, so the agent can't just say it asked.

**And when you're ready to clean up.** Say *"audit this codebase"* to get a ranked list of what an agent without judgement left behind: logic in routers, near-duplicate helpers, abstractions nobody needed, comments narrating the code. You get a step-by-step plan, and nothing is edited until you approve it.

Setup writes `AGENTS.md` (read by every major agent), a `.housekeeper/` folder (packs, checks and safeguards, committed so teammates and CI get them too), and an optional pre-commit hook.

## What's inside

Six short skills (`clean-init`, `clean-work`, `clean-audit`, `clean-safeguard`, `clean-research`, `using-housekeeper`) and 37 packs. Guidance is stacked in four layers: universal principles, then your **domain**, then your **technologies** (with version ranges), then your **sensitive areas**. Your project's own conventions beat all four.

<details>
<summary>All packs</summary>

- **Domains:** backend service, frontend app, library/SDK, CLI tool, data pipeline, game, embedded.
- **Languages:** Python, TypeScript/JS, Go, Java, Kotlin, Rust, C#.
- **Frameworks and data:** FastAPI, Django, Flask, Express, NestJS, Spring Boot, ASP.NET Core, Go HTTP, React, Next.js, Vue, SQLAlchemy, Pydantic, Prisma, JPA/Hibernate, EF Core, PostgreSQL.
- **Sensitive areas:** billing, auth, migrations, deploy, personal data.

Version ranges are in [docs/coverage.md](docs/coverage.md).
</details>

No pack for your stack, or your version is outside a pack's range? The agent researches the official docs once and commits a pack for your project. A weekly freshness check flags packs that fall behind new releases.

## Works with superpowers

housekeeper doesn't plan. [superpowers](https://github.com/obra/superpowers) does that very well. housekeeper feeds superpowers your project's rules through `AGENTS.md` and its skills, so the plans follow your layers and reuse what exists. Audit plans are handed to superpowers to carry out.

## What it won't do

- **Make the model smarter.** Correctness was a wash in the benchmark. housekeeper changes where code goes, not whether it works.
- **Enforce safeguards outside Claude Code.** Other agents get the skills, `AGENTS.md` and the checks, but the approval step there is a strongly worded instruction, not a hook.
- **Rewrite your codebase uninvited.** The audit writes a plan, and you decide what runs.
- **Come free.** Expect about 1.6× the cost per task. Most of it goes on looking before writing, and on reviews when sensitive code is involved.

<details>
<summary>Agent support</summary>

| Agent | Support |
|---|---|
| Claude Code | Full: skills, hooks that enforce safeguards, tested |
| Codex, Cursor, Gemini CLI, Copilot | Skills, `AGENTS.md` and checks. Safeguards are instructions, not enforced |
| Others reading `SKILL.md` or `AGENTS.md` | Best effort |
</details>

<details>
<summary>Updating</summary>

**Claude Code:** run these, then restart Claude Code.

```
/plugin marketplace update housekeeper
/plugin update housekeeper@housekeeper
```

**Other agents:** `npx skills update`.

**Your repos** keep their own copy of the scripts and packs in `.housekeeper/`, so CI and teammates work without the plugin. Updating the plugin doesn't change those copies. When they're out of date, the agent tells you at session start; re-run *"set up housekeeper"* to review and approve each change. See [CHANGELOG.md](CHANGELOG.md).
</details>

## Docs

- [Safeguards and approval](docs/safeguards.md): how approval works, what's protected, known limits.
- [Coverage and freshness](docs/coverage.md): pack versions and how packs stay current.
- [Pack format](docs/pack-format.md): how to write or fix a pack.
- [Benchmark](bench/README.md): the harness, tasks and every run, so you can check my numbers.

## Contributing

The most useful contribution is a pack for a stack you know well. A pack is a short Markdown file. Read [docs/pack-format.md](docs/pack-format.md), then run:

```bash
npm test && npm run check-packs && npm run check-skills
```

## License

MIT
