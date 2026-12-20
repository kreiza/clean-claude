---
name: clean-audit
description: Use when asked to review, assess, clean up or improve an existing codebase's quality - finds layer violations, unused framework idioms, duplication, over- or under-abstraction and comment noise, and writes a ranked improvement plan without changing code
---

# clean-audit

Find what makes this codebase hard to work in, with evidence, and write a ranked, behaviour-preserving plan to fix it. **The audit never edits code.** Its only outputs are the report file and a message. Run commands from the repository root.

## 1. Make sure the project is set up

If `.clean-claude/` doesn't exist, tell the human the audit needs it, and offer to run `clean-init` first. Continue only after init is done and approved. The audit relies on the profile, the packs and the checks.

## 2. Collect the known findings

1. Run `node .clean-claude/bin/cli.mjs run-checks` and keep the output. A `FAIL` or `ERROR` line is a finding.
2. Read each baseline in `.clean-claude/baselines/*.json`. Its `counts` map has keys `<path>|<CODE>` and values (the number of existing violations). These are known findings: group them by path and code, and don't re-report them one by one.
3. Read the native baselines in the config of the tools in `.clean-claude/checks.json`, such as import-linter `ignored_imports` lines (`ignore_imports` before import-linter 2.18) in `pyproject.toml`. Each line is a known layering finding.
4. Don't run `ratchet --update` and don't change any check config.

## 3. Review area by area

Take the areas from the profile's Domains and Layers: one domain path or top-level package at a time (e.g. `app/billing/`, then `app/users/`). For each area:

- Read `.clean-claude/profile.md`, plus only the packs in `.clean-claude/packs/` that apply to that area.
- Read the area's source files. If it has more than about 30, read the entry points (routers, handlers, public modules) and the largest files, and list what you skipped in the report's Summary.
- Look for:
  - **layering**: logic in the wrong layer (queries or business rules in routers, HTTP types in services, commits in repositories).
  - **idiom**: framework features not used where the packs say to (no `Depends()`, a module-global session, hand-rolled validation), or the packs' LLM anti-patterns.
  - **duplication**: helpers, models or schemas that repeat each other or the Reuse map.
  - **over-abstraction**: interfaces with one implementation, factories, wrappers or base classes nothing needs (the packs' `When not to`).
  - **under-abstraction**: the same multi-line logic copied three or more times, or god functions mixing layers.
  - **comments**: comments that restate code, banner or changelog comments, commented-out code.
  - **dead-code**: unused functions, modules, routes or flags (confirm with a search for references).
  - **safety**: anything an area brief (`.clean-claude/packs/<area>.md` `## Review brief`) flags in a sensitive area.
- **With subagents**: run one subagent per area. Give it the area path, the profile path, the pack paths, the category list above and the finding format below. It returns findings only, and must not edit files.
- After all areas, do one cross-area pass for **duplication**: search for symbols and model names that occur in more than one area.

## 4. Record each finding

| Field | Content |
|---|---|
| id | `F1`, `F2`, … |
| category | `layering`, `idiom`, `duplication`, `over-abstraction`, `under-abstraction`, `comments`, `dead-code` or `safety` |
| location | `path:line` |
| evidence | the code or fact that shows it (a short quote, a reference count, a check output line) |
| suggested fix | one line, in the project's layers and idioms |

No evidence means no finding. Don't report style preferences that the profile or packs don't back.

## 5. Write the report

Write `docs/clean-claude/audits/YYYY-MM-DD-audit.md` (today's date) from [templates/audit-plan.md](templates/audit-plan.md). Follow these plan rules:

- **Rank** the steps by payoff vs risk: high payoff and low risk first.
- **Each step is behaviour-preserving** and small enough to review in one sitting. Split anything bigger.
- **Tests first.** For a step that touches code without tests, add a characterisation-test step just before it that pins current behaviour. Set `Tests first:` to that step.
- **Sensitive steps.** Run `node .clean-claude/bin/cli.mjs sensitive <path> ...` on each step's files. Set `Sensitive: <area ids>` and note that the step goes through `clean-safeguard`. Otherwise use `Sensitive: none`.
- **Baselines.** Each step lists the baseline entries it removes (`<path>|<CODE>`, or the `ignored_imports` lines). The final step re-runs `ratchet --update` for each ratchet check and deletes the fixed native-baseline lines, so the baselines shrink.
- Every finding is addressed by a step or listed under `Deferred` in the Summary, with the reason.
- Keep the step syntax as in the template: `### Step N: <title>`, the fields, and `- [ ]` items, so superpowers' executing skills and `clean-work` can carry it out.

## 6. Hand off, without editing code

- Tell the human the report path, the top 3 findings, and the number of steps.
- Offer to carry out the plan:
  - **With superpowers**: don't start a second planning process. Carry the report out with superpowers' executing skills: its steps are checkbox-compatible, and the report is the plan.
  - **Without superpowers**: run the steps one at a time with `clean-work`, sensitive steps through `clean-safeguard`.
- Start only when the human says so. Until then, change nothing but the report file.
