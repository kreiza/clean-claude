import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preToolUse } from "../plugins/housekeeper/skills/clean-init/scripts/hook.mjs";
import { writeApproval } from "../plugins/housekeeper/skills/clean-init/scripts/approval.mjs";
import { briefPaths } from "../plugins/housekeeper/skills/clean-init/scripts/safeguards.mjs";

const NOW = 1_700_000_000_000;
const CFG = {
  areas: [
    { id: "billing", paths: ["app/billing/**"], brief: ["docs/billing.md", ".housekeeper/packs/billing.md"] },
    { id: "security", paths: ["app/api/**"], brief: "security.md" },
    { id: "inline", paths: ["app/x/**"], brief: "Check every amount is a Decimal." },
  ],
};
let root;

before(() => {
  root = mkdtempSync(join(tmpdir(), "cc-hook-briefs-"));
  mkdirSync(join(root, ".housekeeper"));
  mkdirSync(join(root, "docs"));
  writeFileSync(join(root, ".housekeeper", "safeguards.json"), JSON.stringify(CFG));
});
after(() => rmSync(root, { recursive: true, force: true }));

const edit = (file) => preToolUse({ cwd: root, tool_name: "Edit", tool_input: { file_path: file } }, { now: NOW });
const bash = (command) => preToolUse({ cwd: root, tool_name: "Bash", tool_input: { command } }, { now: NOW });
const decision = (r) => r?.hookSpecificOutput.permissionDecision;
const reason = (r) => r.hookSpecificOutput.permissionDecisionReason;

test("briefPaths lists file briefs outside the vendored packs, not inline text", () => {
  assert.deepEqual(briefPaths(CFG), ["docs/billing.md", "security.md"]);
});

test("editing a project review doc asks the human, even inside an approved plan", () => {
  for (const f of ["docs/billing.md", "security.md", join(root, "docs", "billing.md"), "DOCS/Billing.md"]) {
    const r = edit(f);
    assert.equal(decision(r), "ask", f);
    assert.match(reason(r), /review doc/);
  }
  writeApproval(root, { plan: "p.md", areas: ["billing", "security"] }, NOW);
  assert.equal(decision(edit("docs/billing.md")), "ask");
  rmSync(join(root, ".housekeeper", ".state"), { recursive: true, force: true });
});

test("other docs stay free to edit", () => {
  assert.equal(edit("docs/setup.md"), null);
  assert.equal(edit("docs/billing-notes.md"), null);
});

test("shell writes to a review doc ask; reads don't", () => {
  for (const c of ["echo x > docs/billing.md", "sed -i '' 's/a/b/' security.md", "cd docs && tee billing.md < /dev/null", "rm ./docs/billing.md"]) {
    assert.equal(decision(bash(c)), "ask", c);
  }
  assert.equal(bash("cat docs/billing.md"), null);
  assert.equal(bash("echo x > docs/setup.md"), null);
});
