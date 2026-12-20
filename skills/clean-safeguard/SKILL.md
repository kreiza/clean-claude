---
name: clean-safeguard
description: Use when a change touches a sensitive area defined in .clean-claude/safeguards.json, or a clean-claude hook denied an edit - runs a focused AI review and gets human approval for the plan scope
---

# clean-safeguard

Sensitive areas (billing, auth, migrations…) get a focused AI review, then human approval. Approval is **once per plan**: after it, edits inside the approved areas proceed without stopping. Run commands from the repository root.

## 1. Identify the areas

- From a hook denial: the message names them, e.g. `"app/billing/refunds.py" is in sensitive area(s) billing, which this plan has not approved.`
- Otherwise, run `node .clean-claude/bin/cli.mjs sensitive <path> [<path> ...]` for every file the plan creates or edits. It prints `{"<path>": ["<area id>", ...]}`.
- See what's already approved by running this exact command, alone on the line (it doesn't prompt):

  ```
  node .clean-claude/bin/cli.mjs approve --status
  ```

  It prints `{"approval": {"plan", "areas", "approvedAt"} | null, "expired": bool}`.
- The areas to review are the ones `sensitive` or a hook denial reports for the files the plan edits, and that aren't in a current, unexpired approval. An area the change only relates to by topic doesn't count. If `sensitive` reports no areas, stop here and continue with `clean-work`.
- If every area is already covered by a current approval, stop here and continue with `clean-work`. Don't review or approve again.

## 2. Read each area's brief

In `.clean-claude/safeguards.json`, each area has a `brief`: one string, or a list of them.

- **A pack** (a file under `.clean-claude/packs/`): read its `## Review brief` section.
- **A project doc** (any other file, such as `docs/billing.md` or `security.md`): read the whole file. Every rule, checklist item or "must" in it is a brief item.
- **Not a file path:** the string itself is the brief.

With a list, the first entry is the project's own doc, and it wins. Review against all of them, and skip any pack item the doc contradicts; report it as `N/A <item>: project doc <path> overrides`. When the doc and a pack say the same thing, report it once.

## 3. Review

Review the plan, or the proposed diff if there's no plan yet, against every item of every brief.

- **With subagents** (e.g. Claude Code's Agent or Task tool): start a fresh subagent. Give it the brief text, the plan or diff, and the list of files, and ask for one line per brief item.
- **Without subagents**: do a separate, explicit pass. Re-read the brief and go through it item by item, not from memory.

Report exactly one line per brief item:

- `PASS <item>`: how the plan satisfies it.
- `FINDING <item>`: `path:line` or plan step, the evidence, and the fix.
- `N/A <item>`: why it doesn't apply to this change.

For each `FINDING`, fix the plan (or the diff), then re-check that item. Any finding you don't fix goes to the human as an open finding.

## 4. Present the scope to the human

Send one message:

```
Sensitive change: approval needed
Plan: <plan path>
Areas: <id>, <id>
Files: <path>, <path>
Review (<area id>):
  PASS ... / FINDING ... / N/A ...
Open findings: <none | list>
```

The plan must be a file:

- With superpowers, use its plan file.
- When carrying out a `clean-audit` step, use the audit report (`docs/clean-claude/audits/YYYY-MM-DD-audit.md`) as is. Don't copy it.
- Otherwise, save the plan to `docs/clean-claude/plans/YYYY-MM-DD-<topic>.md` first.

## 5. Record the approval

Run this, alone on the line, with **every** area of the plan. A new approval replaces the old one, so include the areas that are already approved too:

```
node .clean-claude/bin/cli.mjs approve --plan <plan path> --areas <id>,<id>
```

- **Claude Code**: this command raises a native permission prompt, and the human's answer to it **is** the approval. Run it right after step 4; don't ask a separate question in chat. If the human declines, stop and ask what to change.
- **Other agents**: run it only after the human has explicitly said yes in chat to the scope from step 4.

Confirm with `node .clean-claude/bin/cli.mjs approve --status`. Approvals expire after 24 hours. If it expired, present the same scope again and repeat this step.

## 6. Proceed

- Edits in the approved areas now go through. Follow `clean-work` steps 4–5.
- If you need to touch a sensitive area that isn't in the approval, stop and repeat from step 1 for that area.
- When the plan is complete, `clean-work` step 6 clears the approval. Run this exact command, alone on the line:

  ```
  node .clean-claude/bin/cli.mjs approve --clear
  ```

## 7. Never write approval state any other way

- Only the `approve` command writes `.clean-claude/.state/`.
- Never create, edit, copy or delete files there with any tool or script.
- Never add `&&`, `;`, pipes or comments to an `approve` command.
- If a hook denies something, follow this skill; don't look for a workaround.

## With superpowers

The superpowers plan already gets the human's approval.

- When writing the plan, include each sensitive area, its files and its step 3 review (via `clean-work`).
- If the plan the human approved already listed these areas with their review findings, that plan approval is step 4. Run step 5 straight after it with no extra question, still through the `approve` command, with the plan's file path.
- If the plan didn't list an area you now need, that area isn't approved. Run steps 1–5 for it.

## Without hooks

On agents without Claude Code hooks, nothing blocks the edit mechanically. Follow these steps anyway. Pre-commit/CI checks (`run-checks`) and code review are the backstop.
