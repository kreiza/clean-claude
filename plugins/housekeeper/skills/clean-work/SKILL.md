---
name: clean-work
description: Use when planning, writing or changing code in a repository that has a .housekeeper/ folder, including while following a superpowers plan - finds code to reuse, applies the project's layers and technology idioms, and runs the project checks
---

# clean-work

Write each change the way a senior engineer on this project would: reuse what exists, put code in the right layer, use the stack's idioms, and prove it with the project's checks. Run every command from the repository root, with root-relative paths.

## 1. Load

- Read `.housekeeper/profile.md`.
- From its Packs table, read only the packs in `.housekeeper/packs/` whose "Applies to" paths match the files you'll touch. The profile beats any pack.
- When dispatching implementer subagents (e.g. superpowers subagent-driven execution), put only the relevant pack excerpts and profile sections in each subagent's prompt, instead of having every subagent reload every pack.

## 2. Reuse search

Before creating a function, class, model, schema or module:

1. Search by name: `rg -n "def <name>|class <Name>|<name> ="` (or your search tool), with likely synonyms.
2. Search by concept: `rg -il "<concept>"` (e.g. `refund`, `currency`, `paginate`), and read the hits that look related.
3. Check the profile's Reuse map.

Then state the result in one or two lines, in exactly this form:

- `Reusing <symbol> (<path>)`
- `No existing <thing>; adding <symbol> in <path> because <reason>`

Extend an existing helper over adding a near-duplicate. If two existing ones overlap, say so rather than adding a third.

Check your own plan too: if the same new definition (a validated parameter, a constant, a query, a check) would go into two or more places, define it once, where the project keeps that kind of shared piece (e.g. annotated parameter types next to the existing ones in `deps.py`), and use it from each place.

## 3. Sensitive check (at planning time)

Run, for every file you plan to create or edit:

```
node .housekeeper/bin/cli.mjs sensitive <path> [<path> ...]
```

It prints `{"<path>": ["<area id>", ...]}`. This output is the only trigger: don't start a safeguard review because a change sounds related to an area (an escalation flow "touches permissions") when no file you edit is in one. If any list is non-empty, load `clean-safeguard` **before editing anything**, and finish its review and approval first, unless `node .housekeeper/bin/cli.mjs approve --status` already covers every one of those areas (an unexpired approval listing them).

If a housekeeper hook denies an edit, don't retry and don't look for another way to write the file. Load `clean-safeguard`.

## 4. Write

- Put each piece in the layer the profile assigns it. Follow the project's naming and file locations.
- Use the idioms from the loaded packs. Apply their `When not to` and `Relax` sections. Don't add interfaces, factories, base classes, wrappers or layers the change doesn't need.
- Comments explain *why*: constraints, trade-offs, non-obvious decisions. Never restate what the code does. No section-banner or changelog comments.
- Keep the change to what the task needs.
- **Don't reformat code you aren't changing.** Run the project's formatter only on lines or files you changed, and only if the project runs it (pre-commit, CI, a `format` script). If it would rewrite untouched lines, revert those hunks before you finish: unrelated churn hides the real change in review.
- **Existing debt isn't a pattern to follow.** If the file you're editing already breaks the profile (queries in a route, a baselined lint violation, an import-linter exception), your new code still follows the profile: put the new query in the data layer even when its neighbours sit in the route. A recorded exception or baseline covers the old code only. If your change removes the last violation an exception covers, remove the exception too.

## 5. Verify

1. Run `node .housekeeper/bin/cli.mjs run-checks`.
   - Exit 0 means every check passed.
   - Exit 1 means a `FAIL`. Fix the code. Never edit a baseline, `checks.json` or a tool config to make it pass.
   - Exit 2 means an `ERROR` (a tool missing, no baseline, bad config). Report it to the human; don't work around it.
   - Never add suppression comments (`# noqa`, `# type: ignore`, `eslint-disable`, `//nolint`) or ignore entries, such as import-linter `ignored_imports` (`ignore_imports` before import-linter 2.18), to get a check passing. If a rule is wrong for this code, ask the human.
   - `run-checks` prints a check's details only when it fails. To see whether you removed baseline violations, run that check's ratchet directly, with the values from its `checks.json` entry: `node .housekeeper/bin/cli.mjs ratchet --baseline <baseline> [--format <format>] [--report <report>] -- <cmd...>`. If it says `improved`, you may lock that in by re-running it with `--update` before `--`. That command asks the human (a permission prompt on Claude Code; elsewhere, ask in chat first).
2. Self-review your diff (`git diff`) against the profile:
   - **Layer placement**: no queries or business rules in the transport layer, no HTTP types below it.
   - **Duplication**: nothing you added already existed (repeat step 2 for each new symbol), and nothing you added appears twice in the diff.
   - **Comment noise**: delete comments that restate the code.
   - **Idiom use**: the packs' idioms were used, and none of their LLM anti-patterns appear.
3. Fix what you found, then re-run `run-checks`.

## 6. Update the profile

`.housekeeper/profile.md` must describe the code as it is after your change. Compare your diff with it and edit only table rows: no prose, no dates. If nothing below applies, change nothing.

- **Reuse map**: add code you made for reuse elsewhere (a helper, type, dependency alias, error class), with its path and what it provides. Update entries you moved or renamed; remove ones you deleted. Leave out one-off code.
- **Layers**: add a row for a new folder that holds a new responsibility. Never rewrite a layer's description to fit code that breaks it.
- **Packs table**: if you changed a dependency manifest or lockfile, update "Project version". If the new version is outside the pack's `versions`, tell the human and suggest `clean-research`. Don't edit the pack.
- **Sensitive code**: if you added code for a sensitive concern (payments, auth, personal data…) that no area's paths match, tell the human and suggest the path. Don't edit `safeguards.json`.
- If the housekeeper section of `AGENTS.md` repeats a layer you changed, update it too, between its markers.

End your final report with one line: `Profile: <what changed>` or `Profile: no changes`.

## 7. Done

If you used an approval for this plan, clear it once the whole plan is complete. Run this exact command, alone on the line:

```
node .housekeeper/bin/cli.mjs approve --clear
```

## With superpowers

When superpowers is active, don't create a separate plan or planning step.

- **While writing or reviewing a superpowers plan**, add to the plan's tasks:
  - the reuse findings from step 2 (the `Reusing …` / `No existing …` lines),
  - the layer of each file,
  - the sensitive areas from step 3, each with its `clean-safeguard` review findings, so that approving the plan approves them too.
- **During execution**, apply steps 2–5 to each task. Steps 6 and 7 run when the plan is complete.

## Without superpowers

- For a single-file change, go straight through steps 1–7.
- For a multi-file change, first write a short plan: each file, its layer, the reuse findings, and the sensitive areas. Get the human's approval before editing.
- If the plan touches a sensitive area, save it to `docs/housekeeper/plans/YYYY-MM-DD-<topic>.md`. `clean-safeguard` approves it by path.
