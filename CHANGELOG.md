# Changelog

## 1.0.0 (2026-12-20)

First release, under the name **housekeeper** (previously developed as clean-claude).

- **Skills:** `clean-init` (set up a repo), `clean-work` (plan and write code that fits the project), `clean-audit` (find bad code and plan fixes), `clean-safeguard` (AI review plus human approval for sensitive areas), `clean-research` (write a pack for a missing or out-of-range technology), `using-housekeeper` (routing).
- **Packs:** 37 packs across universal principles, domains, technologies and business areas, each with version ranges and a freshness check (`npm run check-freshness`).
- **Checks:** project checks with ratchet baselines, so existing debt doesn't block work but new debt does. Optional pre-commit hook instead of forced CI.
- **Safeguards:** a hook protects `.housekeeper/` config and sensitive areas; changes there need an approved plan. Projects can register their own review docs (e.g. `docs/billing.md`) as area briefs.
- **Updates:** at session start, the agent says when a repo's `.housekeeper/bin/` scripts differ from the installed plugin.
- **Benchmark:** blind with/without A/B benchmark on 5 public repos in `bench/`.
