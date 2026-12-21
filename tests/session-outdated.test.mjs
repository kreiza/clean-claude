import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sessionStart } from "../plugins/housekeeper/skills/clean-init/scripts/hook.mjs";

let base, plugin;
before(() => {
  base = mkdtempSync(join(tmpdir(), "hk-outdated-"));
  plugin = join(base, "plugin");
  mkdirSync(plugin);
  writeFileSync(join(plugin, "cli.mjs"), "new cli\n");
  writeFileSync(join(plugin, "hook.mjs"), "hook\n");
  writeFileSync(join(plugin, "notes.txt"), "not a script\n");
});
after(() => rmSync(base, { recursive: true, force: true }));

function repo(name, bin) {
  const root = join(base, name);
  mkdirSync(join(root, ".housekeeper"), { recursive: true });
  writeFileSync(join(root, ".housekeeper", "safeguards.json"), JSON.stringify({ areas: [] }));
  if (bin) {
    mkdirSync(join(root, ".housekeeper", "bin"));
    for (const [f, c] of Object.entries(bin)) writeFileSync(join(root, ".housekeeper", "bin", f), c);
  }
  return root;
}
const ctx = (root, scriptsDir = plugin) => sessionStart({ cwd: root, scriptsDir }).hookSpecificOutput.additionalContext;

test("no hint when the repo's scripts match the installed plugin", () => {
  assert.doesNotMatch(ctx(repo("same", { "cli.mjs": "new cli\n", "hook.mjs": "hook\n" })), /differ from the installed/);
});

test("hint names scripts that differ or are missing in the repo", () => {
  const out = ctx(repo("old", { "cli.mjs": "old cli\n" }));
  assert.match(out, /differ from the installed housekeeper plugin/);
  assert.match(out, /cli\.mjs, hook\.mjs/);
  assert.match(out, /re-run the clean-init skill/);
});

test("no hint when the repo has no vendored scripts", () => {
  assert.doesNotMatch(ctx(repo("nobin")), /differ from the installed/);
});

test("no hint when the hook runs from the repo's own copy", () => {
  const root = repo("self", { "cli.mjs": "anything\n" });
  assert.doesNotMatch(ctx(root, join(root, ".housekeeper", "bin")), /differ from the installed/);
});
