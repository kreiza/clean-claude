import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../plugins/housekeeper/skills/${p}`, import.meta.url), "utf8");
const work = read("clean-work/SKILL.md");

test("clean-work updates the profile between verify and done", () => {
  const headings = [...work.matchAll(/^## (\d+)\. (.+)$/gm)].map((m) => `${m[1]}. ${m[2]}`);
  assert.deepEqual(headings.slice(4), ["5. Verify", "6. Update the profile", "7. Done"]);
  const step = work.slice(work.indexOf("## 6. Update the profile"), work.indexOf("## 7. Done"));
  for (const part of ["Reuse map", "Layers", "Packs table", "clean-research", "safeguards.json", "AGENTS.md", "Profile: no changes"]) {
    assert.ok(step.includes(part), `step 6 mentions ${part}`);
  }
});

test("step references stay in sync with the renumbering", () => {
  assert.match(work, /apply steps 2–5 to each task\. Steps 6 and 7 run when the plan is complete/);
  assert.match(work, /go straight through steps 1–7/);
});

test("AGENTS.md section tells other agents to update the profile", () => {
  assert.match(read("clean-init/templates/agents-section.md"), /update `\.housekeeper\/profile\.md`/);
});
