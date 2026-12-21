# Pack format

A pack is one Markdown file of knowledge for one layer. Packs are thin: ≤ 150 lines, and only what models get wrong. Do not restate what models already know. Packs propose; the project's own conventions decide.

Validate with `npm run check-packs` (runs `check-packs plugins/housekeeper/skills/clean-init/packs`; exit 1 lists errors, exit 2 means the directory doesn't exist).

## Frontmatter

```
---
id: fastapi
layer: technology
kind: framework
versions: ">=0.100 <1"
upstream: pypi:fastapi
checked: 2026-12-20
extends: [python]
summary: One line on what this pack covers
detect:
  files: ["**/pyproject.toml"]
  contains: [fastapi]
---
```

| Field | Rules |
|---|---|
| `id` | Required. kebab-case. Must equal the file name without `.md`. **Globally unique**: vendoring flattens packs to `.housekeeper/packs/<id>.md`, so two packs with one id collide even in different subdirectories. |
| `layer` | Required. `universal`, `domain`, `technology` or `area`. |
| `summary` | Required. One line. |
| `kind` | Technology only, required: `language`, `framework` or `library`. |
| `versions` | Technology only (`check-packs` rejects it on other layers), required. A range in the grammar below (`3.x`, `>=0.100 <1`). `check-packs` rejects anything else. A project version outside the range sends the agent to `clean-research`. |
| `upstream` | Technology only (rejected on other layers), required. Where new releases show up: `npm:<pkg>`, `pypi:<pkg>`, `maven:<group>:<artifact>`, `nuget:<id>`, `go:<module>`, `crates:<crate>`, or `endoflife:<product>` for languages and runtimes (endoflife.date product ids such as `python`, `go`, `rust`, `kotlin`, `dotnet`, `eclipse-temurin`, `postgresql`). See Freshness. |
| `checked` | Technology only (rejected on other layers), required. A real calendar date `YYYY-MM-DD`, not in the future: the day a person or agent last verified the pack against the upstream docs. |
| `extends` | List of pack ids. Every id must exist. A `framework` must extend at least one pack. |
| `replaces` | Optional, kebab-case pack id. Only on a project pack written by `clean-research` for a version outside a plugin pack's `versions`. Its id is `<plugin-id>-<major>-<minor>` of the project version (`fastapi-0-75` with `replaces: fastapi`). `clean-init` doesn't vendor the replaced pack, and the profile's Packs table lists the replacement in its place. Packs for technologies with no plugin pack keep a plain id that must not collide with a plugin pack id. |
| `applies` | Optional, `technology` and `domain` only (areas use `## Sensitive paths`). Non-empty inline list of non-empty glob strings: the default "Applies to" for the pack in the profile's Packs table, e.g. `["**/*.py"]`. `clean-init` narrows it to where the technology lives in the repo. `detectPacks` returns it. |
| `detect` | Optional map with `files`, `contains`, `paths` (see Detection). |

### Frontmatter subset

The parser is a minimal built-in one, not YAML:

- `key: value` scalars, optionally quoted with `"` or `'`.
- Inline lists: `[a, b]`. Quote items that contain commas.
- One level of nesting, indented 2 spaces (`detect:` and its keys).
- Block-style lists (`- item` on separate lines) are **not supported**. Use `[a, b]`.
- No multi-line values, no deeper nesting.

### Version ranges

`versions` is a small subset of semver ranges:

- A comparator is `>=`, `>`, `<=`, `<` or `=` followed by a version with 1–3 numeric parts (`>=3.10`, `<1`, `=2.0.1`). Missing parts count as 0.
- `N.x` means `>=N <N+1`; `N.M.x` means `>=N.M <N.M+1`.
- Comparators separated by spaces must all hold (AND). Groups separated by `||` are alternatives (OR): `4.x || 5.x`.
- Nothing else: no `^`, `~`, `*`, bare versions or tags like `latest`.
- Prerelease versions (`-rc1`, `-beta`, `.M1`, `-preview`) never satisfy a range. Maven `.RELEASE`, `.Final` and `.GA` count as stable.

## Freshness

`npm run check-freshness` (`freshness <packsDir> [--max-age <days>] [--json]`) looks up each technology pack's `upstream` for the latest stable release:

| Scheme | Source |
|---|---|
| `npm` | `registry.npmjs.org/<pkg>/latest` |
| `pypi` | `pypi.org/pypi/<pkg>/json`, `info.version` |
| `maven` | `repo1.maven.org/maven2/<group path>/<artifact>/maven-metadata.xml`, newest stable `<version>` |
| `nuget` | `api.nuget.org/v3-flatcontainer/<id>/index.json`, newest stable |
| `go` | `proxy.golang.org/<module>/@latest` (case-encoded) |
| `crates` | `crates.io/api/v1/crates/<crate>`, `max_stable_version` |
| `endoflife` | `endoflife.date/api/<product>.json`, newest cycle's `latest` |

It prints one line per pack: `OK`, `OUTDATED` (latest not in `versions`), `STALE` (`checked` older than 180 days by default) or `ERROR` (lookup failed). Exit 1 if any pack is OUTDATED or STALE, 2 if lookups failed and nothing is OUTDATED or STALE, 0 otherwise. A weekly workflow runs it on this repository; see the README's "Keeping packs current".

## Sections per layer

Each is a `## ` heading in the body, spelled exactly.

| Layer | Required sections |
|---|---|
| `universal` | `Principles`, `When not to` |
| `domain` | `Priorities`, `Relax`, `LLM anti-patterns` |
| `technology` | `Idioms`, `LLM anti-patterns`, `When not to`, `Checks` |
| `area` | `Review brief`, `Sensitive paths` |

## Detection

- `universal` packs always apply.
- `detect.files`: globs matched against each file's path **relative to the repo root**. `pyproject.toml` matches only the root file. Use `**/pyproject.toml` to match at any depth. The file walk is limited to depth 3.
- `detect.contains`: optional strings, matched case-insensitively against the content of files matched by `files`. With `contains`, a file must match a `files` glob **and** contain at least one string. `contains` without `files` matches nothing.
- `detect.paths`: globs matched against the **full** tree (no depth limit). Typical for `area` packs, e.g. `["**/billing*"]`.
- A pack matches if `files` (with `contains`) or `paths` hits.
- `domain` and `area` matches are only *suggested*; the user confirms them. `technology` matches are applied.
- Skipped directories (such as `node_modules` and `.git`) are never walked.

## Composition order

Selected packs are expanded through `extends` (transitively), then ordered by layer (`universal`, `domain`, `technology`, `area`), then by `extends` depth (a pack after the packs it extends), then by id. Later packs are more specific. Project files in `.housekeeper/` beat all of them.

## Examples

Universal (`plugins/housekeeper/skills/clean-init/packs/universal/minimal.md`):

```
---
id: minimal
layer: universal
summary: Keep changes small and reversible
---
## Principles
- Change only what the task needs.
## When not to
- Throwaway scripts.
```

Domain:

```
---
id: web-api
layer: domain
summary: Network-facing services
detect:
  paths: ["**/routes/**"]
---
## Priorities
- Validate input at the boundary.
## Relax
- Internal helpers need no defensive checks.
## LLM anti-patterns
- Catching broad exceptions to return 200.
```

Technology:

```
---
id: python
layer: technology
kind: language
versions: 3.x
upstream: endoflife:python
checked: 2026-12-20
summary: Python idioms models get wrong
detect:
  files: ["**/pyproject.toml"]
---
## Idioms
- Use `pathlib`, not string paths.
## LLM anti-patterns
- Mutable default arguments.
## When not to
- Notebooks.
## Checks
- `ruff check .`
```

Area:

```
---
id: billing
layer: area
summary: Money-handling code
detect:
  paths: ["**/billing*"]
---
## Review brief
- Amounts are integers in minor units.
## Sensitive paths
- `**/billing/**`
```
