# Changelog

## 1.1.0 (2026-12-21)

- **The profile keeps itself current.** `clean-work` has a new step, "Update the profile", before Done. The agent compares its diff with `.housekeeper/profile.md` and updates the reuse map, the layers and the project versions in the packs table, in the same change. It reports new sensitive code no area covers, or a dependency that moved outside a pack's range, instead of editing protected files. Its final report ends with `Profile: …`.
- The `AGENTS.md` section tells other agents to do the same. Existing repos get that line the next time setup is re-run.

## 1.0.2 (2026-12-21)

- The plugin now lives in `plugins/housekeeper/`, and only that folder is installed: about 0.5 MB instead of 6 MB. The benchmark, tests and docs stay in the repo and are no longer copied into every install. Nothing changes for users; `/plugin update` picks it up as usual.

## 1.0.1 (2026-12-21)

- `npm test` runs on Node 22 and newer. Those versions treated the `tests/` directory argument as a single file, so no tests ran and the command failed; the script now passes the test files explicitly.
- CI runs the tests and the pack and skill checks on Node 18, 22 and 24 for every push and pull request.
- README rewritten, with the benchmark chart and a real before/after.

## 1.0.0 (2026-12-20)

First release, under the name **housekeeper** (previously developed as clean-claude).

- **Skills:** `clean-init` (set up a repo), `clean-work` (plan and write code that fits the project), `clean-audit` (find bad code and plan fixes), `clean-safeguard` (AI review plus human approval for sensitive areas), `clean-research` (write a pack for a missing or out-of-range technology), `using-housekeeper` (routing).
- **Packs:** 37 packs across universal principles, domains, technologies and business areas, each with version ranges and a freshness check (`npm run check-freshness`).
- **Checks:** project checks with ratchet baselines, so existing debt doesn't block work but new debt does. Optional pre-commit hook instead of forced CI.
- **Safeguards:** a hook protects `.housekeeper/` config and sensitive areas; changes there need an approved plan. Projects can register their own review docs (e.g. `docs/billing.md`) as area briefs.
- **Updates:** at session start, the agent says when a repo's `.housekeeper/bin/` scripts differ from the installed plugin.
- **Benchmark:** blind with/without A/B benchmark on 5 public repos in `bench/`.
