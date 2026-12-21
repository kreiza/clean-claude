import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preToolUse } from "../plugins/housekeeper/skills/clean-init/scripts/hook.mjs";

// Found by the benchmark: an area listing exact files denied read-only commands that mentioned their folder.
const CFG = {
  areas: [
    { id: "auth", paths: ["backend/app/core/security.py", "backend/app/api/deps.py", "backend/app/api/routes/users.py"], brief: "b" },
    { id: "billing", paths: ["app/billing/**"], brief: "b" },
  ],
};
let root;
before(() => {
  root = mkdtempSync(join(tmpdir(), "cc-hook-reads-"));
  mkdirSync(join(root, ".housekeeper"));
  writeFileSync(join(root, ".housekeeper", "safeguards.json"), JSON.stringify(CFG));
});
after(() => rmSync(root, { recursive: true, force: true }));
const bash = (command) => preToolUse({ cwd: root, tool_name: "Bash", tool_input: { command } }, { now: 1 });
const decision = (r) => r?.hookSpecificOutput.permissionDecision ?? null;

test("reads with stderr or stdout sent to /dev/null are not writes", () => {
  for (const c of [
    "cat .housekeeper/profile.md backend/app/models.py 2>/dev/null",
    "ls backend/app/api > /dev/null",
    "grep -rn Depends backend/app 2>&1 | head",
    "cat app/billing/service.py 2>/dev/null",
  ]) assert.equal(decision(bash(c)), null, c);
});

test("exact-file areas only match their own files, not every file in the folder", () => {
  assert.equal(decision(bash("echo x > backend/app/models.py")), null);
  assert.equal(decision(bash("sed -i '' s/a/b/ backend/app/crud.py")), null);
  assert.equal(decision(bash("echo x > backend/app/core/security.py")), "deny");
  assert.equal(decision(bash("cd backend && echo x > app/api/deps.py")), "deny");
});

test("real writes into a glob area are still denied", () => {
  assert.equal(decision(bash("echo x > app/billing/service.py 2>/dev/null")), "deny");
  assert.equal(decision(bash("cp a.py app/billing/")), "deny");
});
