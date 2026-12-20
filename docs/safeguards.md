# Safeguards and approval

Sensitive areas (billing, auth, migrations, deploy, personal data, or your own) are listed in `.clean-claude/safeguards.json`. Each has paths and a **brief**: the checklist the reviewer goes through.

## Briefs

- **A pack brief** is the `## Review brief` section of an area pack, e.g. `.clean-claude/packs/billing.md`.
- **A project doc** is your own review guide, e.g. `docs/billing.md` or `security.md`. Init finds these and proposes them. It's read whole, and it wins over a pack.
- An area can have both: `"brief": ["docs/billing.md", ".clean-claude/packs/billing.md"]`. Your doc comes first. Pack items it contradicts are skipped.
- A doc with no matching pack becomes a custom area (`security`, `payments-provider`…).

## How approval works

1. The agent edits a file in a sensitive area. On Claude Code the hook **denies** the edit and points to `clean-safeguard`.
2. `clean-safeguard` runs a focused AI review against the area's briefs, one line per item (`PASS`, `FINDING` or `N/A`), and shows you the result.
3. You approve the plan's scope. The agent runs `approve --plan <file> --areas <ids>`, which raises a native permission prompt you must accept. The model can't fake it.
4. Approval is **once per plan**. Edits inside the approved areas then go ahead without stopping. Touching a sensitive area outside the plan starts a new review and approval.
5. An approval lasts until `approve --clear`, a new session, or 24 hours, whichever comes first. Resuming, clearing or compacting a session keeps it.

If an approved superpowers plan already lists the area and its review, that approval counts. There's no second stop.

## Always protected

These always prompt you, whatever has been approved:

- edits to `.clean-claude/safeguards.json`, `checks.json`, `bin/`, `packs/` and `baselines/`;
- edits to your project review docs used as briefs (e.g. `docs/billing.md`), so an agent can't weaken the checklist before the review;
- `ratchet --update`, which changes the recorded baseline;
- `git commit` or `git push` with `--no-verify` (or `git commit -n`).

## Where checks run

`node .clean-claude/bin/cli.mjs run-checks` runs every check. Init asks where it should run:

- **Pre-commit hook**: the default when the repo uses the [pre-commit](https://pre-commit.com) framework. Without it, init offers a plain `.git/hooks/pre-commit`. That file isn't committed, so each clone installs it again.
- **CI**: add the one command to any pipeline (GitHub Actions, GitLab, Jenkins…). clean-claude writes no pipeline files.
- Both, or neither.

## Limits

- Shell enforcement is a best-effort substring check. A determined model can get past it with variable expansion or by running a script. Checks and human review are the backstop.
- The hook doesn't cover MCP filesystem tools.
- Off Claude Code, safeguards and approvals are instructions plus checks, not enforced.
- Approvals live locally in `.clean-claude/.state/` (gitignored).
- Planned: CI-side safeguards for non-Claude agents, such as flagging PRs that touch sensitive areas or generating CODEOWNERS.
