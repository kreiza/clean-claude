import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const template = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-audit/templates/audit-plan.md", import.meta.url));
const FIELDS = ["Findings:", "Risk:", "Sensitive:", "Tests first:", "Changes:", "Verify:", "Baseline entries removed:"];

test("audit plan template has every section, step field and a checkbox", () => {
  const text = readFileSync(template, "utf8");
  for (const h of ["## Summary", "## Findings", "## Plan", "### Step 1:"]) assert.ok(text.includes(h), `missing ${h}`);
  for (const f of FIELDS) assert.ok(text.includes(f), `missing field ${f}`);
  assert.match(text, /\| *id *\| *category *\| *location *\| *evidence *\|/i);
  assert.match(text, /^- \[ \] /m);
});
