---
name: clean-init
description: Use when setting up clean-claude in a new or existing repository, or re-running setup after the stack changed - detects technologies, proposes the project profile, packs, checks and safeguards for approval, then writes them
---

# clean-init

Set up `.clean-claude/` for this repository: a project profile, the packs that apply, mechanical checks, and safeguards for sensitive areas. **Propose first, write only after the human approves.** Before approval, write nothing inside the repo. Nothing here generates application code.

## The CLI

- **Before step 4 (vendoring)**, run the CLI from this skill's own copy: `node "<this skill's base directory>/scripts/cli.mjs"`, where the base directory is the one you loaded this SKILL.md from.
  - Below, `<cli>` means that command and `<skill>` means this skill's directory. Plugin packs live in `<skill>/packs/`.
- **From step 4 on**, always use the vendored copy: `node .clean-claude/bin/cli.mjs`.
- Run every command from the repository root.

**Permission prompts are expected.** On Claude Code the hook asks the human before file-tool edits and shell writes (`cp`, `mv`, `>`, `tee`, …) to `.clean-claude/safeguards.json`, `checks.json`, `bin/**`, `packs/**` or `baselines/**`. `ratchet --update` also asks the human; `vendor` doesn't. Let each prompt happen. Never route around it (another tool, a script, a temp file plus rename). If the human declines, stop and ask what to change.
- **If a protected write is refused without a human decision** (a headless or non-interactive session can't answer prompts), don't stop the setup. Write that file's intended content to `.clean-claude/.tmp/pending/<same relative path>` (git-ignored), treat it as in place for the remaining steps (the profile, AGENTS.md, check runs that don't need it), and carry on. At the end, list every pending file with the one command that installs them all, e.g. `cp -R .clean-claude/.tmp/pending/. .clean-claude/`, followed by the baseline and `run-checks` commands still to run.

## Steps

### 1. Detect

1. Run `<cli> detect --root .`. It prints `{"packs": [{id, layer, path, suggested, applies?}]}`.
   - `technology` packs apply. `domain` and `area` packs have `suggested: true`: propose them, the human confirms.
   - `universal` packs (`principles`) always apply.
2. Read the manifests and lockfiles for exact versions: `pyproject.toml`, `uv.lock`, `poetry.lock`, `requirements*.txt`, `package.json` and its lockfile, `go.mod`, `Cargo.toml`, `pom.xml`, `build.gradle*`, `*.csproj`.
3. Compare each technology pack's frontmatter `versions` (in `<skill>/packs/<path>`) with the project's version.
4. List the technologies `detect` can't report because no pack exists: languages, frameworks, ORMs and data or validation libraries. Skip minor utility dependencies.
5. For each technology with no pack, or with a version outside the pack's `versions`, load `clean-research`.
   - It drafts the pack in a temp directory outside the repo and validates it there. Nothing goes into `.clean-claude/packs/` until step 4.
   - A version outside a plugin pack's range gives a replacement pack: id `<plugin-id>-<major>-<minor>` of the project version (e.g. `fastapi-0-75`), with `replaces: fastapi`.
   - A technology with no plugin pack gets a plain id. It must not collide with a plugin pack id (check the `detect` output or `ls <skill>/packs/*/`).
6. Run `<cli> review-docs --root .`. It prints `{"docs": [{path, area, reason}]}`: the project's own review guides, such as `docs/billing.md` or `security.md`. `area` is the area the file name suggests, or `null` for a generic guide. Also check AGENTS.md, CLAUDE.md and CONTRIBUTING.md for links to review guides the scan missed. Read each doc found.

### 2. Read the code (existing repos only)

- Find the layers: `ls` the source tree, then read 2–3 representative files per layer (a router, a service, a repository, a model, a test). Don't read the whole repo.
- Record what the code **actually** does: layers and their paths, naming, where things live, how DI, sessions, errors and config work.
- Build the reuse map: shared helpers, base classes, models, schemas, dependencies and error types, as `path → what it provides`. Search for `utils`, `common`, `core`, `deps`, `base`, `errors` and `money`.
- Note where the project differs from a pack, and sort each difference:
  - **Convention**: a deliberate choice the pack doesn't warn against, such as naming, folder layout, error shape or the lint tool. **The project wins**; it becomes a Conventions entry.
  - **Debt**: the code does what a pack's `## LLM anti-patterns` lists or a domain pack says to avoid, such as business logic or queries in route handlers, or transport calling the database in a non-trivial app. Never record debt as a convention by default, even when the whole codebase does it. Propose: new code follows the pack, existing code goes into the baseline, and `clean-audit` plans the clean-up. Offer to keep it as a convention only when the pack's `## When not to` or `## Relax` covers this case (e.g. thin CRUD with no business rules), and quote that line.
    - **Recommend by kind of debt.** For **placement debt** (work in the wrong layer: queries, rules or transactions in transport code), recommend that new code follows the pack, because each new instance deepens the problem. For **consistency debt** (a codebase-wide style the packs would do differently: the error type services throw, `any`, naming, an older API style that isn't deprecated), recommend keeping it as a convention and changing it project-wide through `clean-audit`. One feature in a second style makes the codebase less consistent, not cleaner. Deprecated APIs and missing transactions count as placement debt: new code avoids them. State which kind each item is.
    - **A missing layer isn't debt; a layer doing another's job is.** If the codebase consistently skips an optional layer (no repository layer, services call the ORM directly, no service layer in a thin app), that's a **Convention**: new code follows it, and adding the layer for one feature only makes the code inconsistent. Debt is work in the wrong layer: queries, business rules or transactions in transport code, HTTP types in the data layer, a domain module importing the API layer.

### 3. Propose: one message, then wait

Send a single message with these headings, then stop until the human approves or edits:

1. **Domains**, each with its paths.
   - After the detected domains, list the domain packs `detect` never suggests (`library-sdk`, which has no automatic detection) and any others the code reading makes plausible but `detect` missed (e.g. `cli-tool` for a package with a console entry point but no CLI framework). Ask the human to confirm or add them. List the domain pack ids with `ls <skill>/packs/domains/`.
   - Weak signals need a question, not an assumption: `data-pipeline` suggested only because of a lone exploratory notebook (`*.ipynb`), with no orchestrator, dbt project or `dags/`, is usually not a pipeline. `cli-tool` suggested because a CLI library appears only as a dev dependency, a transitive or secondary helper (a `scripts/` utility in a web app), or in `package.json` text such as `keywords` or `description`, is not a CLI product. Check the manifest's entry points (`[project.scripts]`, `bin`, `[[bin]]`, a `main` package), say what the signal was, and ask.
2. **Packs**: id, pack `versions`, project version, and any research done.
   - For each researched draft: a summary, its key rules, and its sources. Name the plugin pack it replaces, if any.
3. **Layers**: path, what it holds, what it may import.
4. **Conventions**, marking each place where the project differs from a pack ("project wins over `fastapi`: …").
   - Then **Debt**, as a separate list: each item with its pack rule, a file or two as evidence, and the question "new code follows the pack (recommended), or keep this as a convention?"
5. **Reuse map.**
6. **Sensitive areas**: one per suggested area pack and one per project review doc (step 1.6), with the project's real paths (narrower than the pack's defaults where possible). Ask which to keep.
   - **The project's doc is the primary brief.** When a review doc and an area pack cover the same area (`docs/billing.md` and the `billing` pack), make one area with both briefs, the doc first. Say which pack items the doc contradicts; the doc wins and those items are dropped.
   - A review doc with no matching area pack becomes a custom area. Its id comes from the doc's `area` or file name (`security`, `payments-provider`), and its brief is the doc alone.
   - A doc's `area` is a guess from its file name. For each doc, propose the paths it protects from what the doc describes, and ask. A generic review guide (`area: null`) may cover the whole app or nothing; ask.
   - **Scope each area to the code that implements the concern, not the code that uses it.** For `auth`: password, token and session code, the auth dependencies, login and permission checks. Not every route that takes a `CurrentUser`. For `billing`: money calculation, charging, invoicing, provider calls. Not every screen that shows a price. Test: a bug in this file alone could break the concern. Prefer exact files and narrow globs, and give one line per entry on why it's critical. An area that covers ordinary feature code sends every routine change through review.
     - **Mixed files stay out.** A file that holds one concern function among ordinary feature code (`crud.py` with `authenticate()` next to `create_item()`, a `utils.py` with one token helper) is not part of the area. Name those functions in the area's Conventions entry instead, so reviews of changes to them still apply the brief.
     - **Model and schema files aren't `migrations`.** The area is the migration scripts and their config. A model change shows up there as a new migration file anyway.
     - Aim for an area of a few files. More than ~10 files in one area, or any file that most features touch, means it's too broad: narrow it before proposing.
   - Dry-run each proposed glob against `git ls-files` (or a file walk when there's no git). Show the matched files and the count per glob, so the human can narrow over-broad globs before anything is written. Files under `docs/clean-claude/` and `docs/superpowers/` never count as sensitive.
7. **Checks to install**: each pack's `## Checks` entries, adapted to the project's runner (`uv run`, `poetry run`, `npx`), and marked as ratchet, native baseline or plain. Say which tools would be new dev dependencies.
   - **Lint rules follow the project's own config.** In an existing repo, keep its rule selection. Add only rules that catch a pack's `## LLM anti-patterns` or a bug class (e.g. `B` for mutable defaults, `FAST` for FastAPI, `DJ` for Django, `S201` for Flask). Don't add style families the project hasn't adopted (`SIM`, `RET`, `C4`, `PL*`, stylistic ESLint presets). Agents rewrite working code into denser forms to satisfy them, and readability gets worse.

Apply the human's edits. Re-send only the parts that changed.

### 4. Vendor

1. Write each approved `clean-research` draft to `.clean-claude/packs/<id>.md`. On Claude Code this raises the permission prompt.
2. Run `<cli> vendor --root . --packs <ids>`. `<ids>` is comma-separated with no spaces, e.g. `--packs principles,backend-service,fastapi,billing`.
   - List only approved **plugin** pack ids, `principles` included. `extends` ancestors are added automatically.
   - Never list packs written by `clean-research`: they're already in `.clean-claude/packs/`, and an id vendor doesn't know makes it exit 2 with `unknown pack ids`.
   - Never list a plugin pack that a researched pack `replaces`. If another approved pack `extends` it, vendor adds it back as an ancestor: tell the human, and keep only the replacement in the profile's Packs table.
   - It prints `{"written": [...], "skipped": [...]}` and adds `.clean-claude/.state/` to `.gitignore`.
3. `vendor` never overwrites a differing file; it reports it in `skipped`. For **each** skipped file:
   - Show `diff -u <existing> <source>`. The source is `<skill>/scripts/<name>` for `bin/`, and `<skill>/packs/<path>` for `packs/`.
   - Ask whether to overwrite it. Default to keep: a differing pack is usually a project customisation or a `clean-research` result.
   - On yes, `cp <source> <existing>`. On Claude Code this raises the permission prompt.
4. Run `node .clean-claude/bin/cli.mjs check-packs .clean-claude/packs`. It must print `ok: N packs`. Fix any pack errors before going on.

### 5. Write the config

- `.clean-claude/profile.md` from [templates/profile.md](templates/profile.md). Fill every section from the approved proposal and delete the `<!-- -->` hints.
  - The Packs table lists a replacement pack (`fastapi-0-75`) in place of the plugin pack it replaces. `clean-work` loads packs from this table, so the original is never loaded.
  - "Applies to" defaults to the pack's `applies` (from `detect`), narrowed to the paths where that technology lives in this repo. In a monorepo scope it, e.g. the react pack to `web/**/*.tsx`, not every `.tsx`.
  - Add a `## Research notes` line per researched pack: `<id> (<range>): <source links>`.
- `.clean-claude/safeguards.json`, shaped like [templates/safeguards.json](templates/safeguards.json). One entry per approved area: `id` is the area pack id or the custom area's id, and `paths` holds root-relative globs. `brief` is `.clean-claude/packs/<id>.md` for a pack area, the doc's path for a custom area, or a list with the project doc first (`["docs/billing.md", ".clean-claude/packs/billing.md"]`). Project docs stay where they are; don't copy them into `.clean-claude/`. Once listed, the hook asks the human before any edit to them. With no areas, write `{"areas": []}`.
- `.clean-claude/checks.json`, shaped like [templates/checks.json](templates/checks.json). Each check has `name` and `cmd` (an argv array, no shell), plus `baseline` (`.clean-claude/baselines/<name>.json`) for ratchet checks. With no checks, write `{"checks": []}`. `run-checks` exits 2 if the file is missing.
- Compose the checks from the approved packs' `## Checks`: one entry per tool per project root.
  - Entries with the same name from several packs are one entry. A pack that says "replace X" removes X.
  - Where a pack shows two `cmd` forms (e.g. `./mvnw` and `./gradlew`), pick the one that matches the project's build tool. Packs show the bare tool; prefix the project's runner (`uv run`, `poetry run`, `npx`) as in step 3.
  - In a polyglot repo or monorepo, suffix the name per root or ecosystem (`archunit-jvm`, `eslint-web`), each with its own baseline. `run-checks` exits 2 on a repeated name or baseline.
- **Ratchet** suits tools that print `file:line[:col]: CODE message` (`format: lines`, e.g. `ruff check --output-format concise`), SARIF 2.1.0 (`format: sarif`, read from stdout or from a `report` file under `.clean-claude/.tmp/`) or ESLint JSON (`format: eslint-json`). Other tools run as plain checks, using their native baseline for existing violations (import-linter `ignored_imports`; `ignore_imports` before 2.18).

### 6. Native tool config

- Add each approved check's config from its pack's `## Checks` (e.g. `[tool.ruff.lint]`, `[tool.importlinter]` in `pyproject.toml`). Replace placeholders such as `<project_pkg>`.
- Merge into the existing config: use `extend-select` and keep the project's ignores and settings.
- For an existing config file, show the diff and get a yes **before** writing it.
- Add a tool as a dev dependency only if the human approved that in step 3.

### 7. Baselines (existing repos only)

1. For each check with a `baseline`, run its `cmd` through the ratchet, with `--format` and `--report` copied from that `checks.json` entry (leave out the ones the entry doesn't have):
   `node .clean-claude/bin/cli.mjs ratchet --baseline <baseline> [--format <format>] [--report <report>] --update -- <cmd...>`
   On Claude Code each one raises a permission prompt. It prints `baseline written: <path> (N keys)`. The ratchet refuses flags that contradict the entry.
   - Exit 2 with "tool failed and produced no parseable violations" (`format: lines`) means the tool isn't installed, or its output isn't `file:line: CODE`. Fix the command, or make it a plain check.
   - For `sarif` or `eslint-json`, "cannot parse" or "no report written" means the tool's output flag or the `report` path is wrong: the tool must write SARIF/ESLint JSON to stdout or to exactly the `report` file. Fix the flag or path; don't switch the check to `lines`.
2. For native-baseline checks, run the tool and add each existing violation to its ignore list (import-linter `ignored_imports`, one line each; `ignore_imports` before 2.18).
3. Run `node .clean-claude/bin/cli.mjs run-checks`. It must exit 0, with every line `PASS`. If a plain check fails on existing code, give it a native baseline or a ratchet, or drop it with the human's agreement. Never silently delete rules to get green.

### 8. Agent instruction files

- Fill [templates/agents-section.md](templates/agents-section.md) from the profile. Keep it ≤ 60 lines, Top idioms ≤ 10 lines, and keep both markers.
  - Each sensitive area line names its project review doc, if it has one, so agents read the doc while planning, not only at review time.
- `AGENTS.md`:
  - Has the markers: replace what's between them.
  - Exists without the markers: append the section.
  - Doesn't exist: create it with the section.
  - Show the diff for an existing file before writing.
- `CLAUDE.md` and `GEMINI.md`: if the line `@AGENTS.md` is missing, add it as the first line, creating the file if needed. Codex, Cursor and Copilot read `AGENTS.md` directly.

### 9. Where checks run

1. **Ask the human** where `node .clean-claude/bin/cli.mjs run-checks` should run: pre-commit hook, CI step, both, or neither.
   - If `.pre-commit-config.yaml` exists, the default is the pre-commit hook. Otherwise there is no default: ask.
2. **Pre-commit hook, with the pre-commit framework** (`.pre-commit-config.yaml` exists):
   - Append the local hook entry from [templates/pre-commit-hook.yaml](templates/pre-commit-hook.yaml) under `repos:`. Indent the entry to match the existing `repos:` entries.
   - Show the diff and get a yes before writing.
3. **Pre-commit hook, no pre-commit framework:** offer a plain git hook from [templates/git-pre-commit.sh](templates/git-pre-commit.sh).
   - If `.git/hooks/pre-commit` already exists, show it and ask. Never overwrite it silently.
   - Install it as `.git/hooks/pre-commit` and make it executable (`chmod +x`).
   - Tell the human that `.git/hooks` isn't committed, so each clone needs this step again. Offer to add a one-line note to the README.
4. **CI step:** clean-claude writes no pipeline files.
   - Print the single command to add to the project's pipeline (Jenkins, GitHub Actions, GitLab or another): `node .clean-claude/bin/cli.mjs run-checks`. It needs Node ≥ 18 plus the project's tools.
   - If you detect the CI the repo uses, add a one-line example for it, e.g. GitHub Actions `- run: node .clean-claude/bin/cli.mjs run-checks`, GitLab `script: [node .clean-claude/bin/cli.mjs run-checks]`, Jenkins `sh 'node .clean-claude/bin/cli.mjs run-checks'`.

### 10. Summary and commit

- Show `git status --short` and a one-line purpose for each new or changed file.
- Commit only if the human agrees. Stage the files by name, not `git add -A`, using the message `chore: set up clean-claude`.

## Re-running on an initialised repo

Run the same steps against what exists:

- An existing replacement pack in `.clean-claude/packs/` (with `replaces:` and a `versions` range that covers the project's version) satisfies step 1.5, so don't research it again.
- Step 3 proposes only changes to the current profile, packs, areas and checks.
- Every write shows a diff first.
- Step 4 reports changed plugin scripts or packs as `skipped`. Handle them as in step 4.
- For each vendored pack in `.clean-claude/packs/` that has a plugin pack with the same id, compare their `checked` dates. If the plugin's copy is newer, show the human the diff between the two and offer to update the vendored pack. Vendored packs are protected files, so on Claude Code the hook asks before the write; expect the prompt and don't route around it. Packs written by `clean-research` (with `replaces:` or no plugin counterpart) are not compared.
- Re-record a baseline only when the human asks. If `ratchet --update` prints `WARNING: baseline increased`, show it to the human.

## Empty repository

- Skip steps 2 and 7. Propose layers from the domain and technology packs, and mark them "proposed, no code yet".
- With no existing violations, configure every check as a plain check (no `baseline`).
- Generate no application code.
