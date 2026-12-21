import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { findProjectRoot, loadSafeguards, matchSensitive } from "../plugins/housekeeper/skills/clean-init/scripts/safeguards.mjs";

const cli = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-init/scripts/cli.mjs", import.meta.url));
const CFG = { areas: [{ id: "billing", paths: ["app/billing/**", "app/**/payments*.py"], brief: ".housekeeper/packs/billing.md" }] };
let root;

before(() => {
  root = mkdtempSync(join(tmpdir(), "cc-sg-"));
  mkdirSync(join(root, ".housekeeper"));
  mkdirSync(join(root, "app", "billing"), { recursive: true });
  writeFileSync(join(root, ".housekeeper", "safeguards.json"), JSON.stringify(CFG));
});
after(() => rmSync(root, { recursive: true, force: true }));

const sg = () => loadSafeguards(root);

test("matchSensitive handles absolute, backslash and nested globs", () => {
  assert.deepEqual(matchSensitive(root, join(root, "app/billing/charge.py"), sg()), ["billing"]);
  assert.deepEqual(matchSensitive(root, "app\\billing\\charge.py", sg()), ["billing"]);
  assert.deepEqual(matchSensitive(root, "app/api/payments_v2.py", sg()), ["billing"]);
});

test("matchSensitive returns [] outside root or non-matching", () => {
  assert.deepEqual(matchSensitive(root, "/elsewhere/app/billing/x.py", sg()), []);
  assert.deepEqual(matchSensitive(root, join(root, "app/users.py"), sg()), []);
  assert.deepEqual(matchSensitive(root, "../app/billing/x.py", sg()), []);
});

test("findProjectRoot walks up; null when absent", () => {
  assert.equal(findProjectRoot(join(root, "app", "billing")), root);
  assert.equal(findProjectRoot(mkdtempSync(join(tmpdir(), "cc-none-"))), null);
});

test("loadSafeguards: missing file gives empty areas", () => {
  const r = mkdtempSync(join(tmpdir(), "cc-empty-"));
  assert.deepEqual(loadSafeguards(r), { areas: [] });
  rmSync(r, { recursive: true });
});

test("loadSafeguards throws SafeguardsError on bad JSON or missing areas, with path", () => {
  const r = mkdtempSync(join(tmpdir(), "cc-bad-"));
  mkdirSync(join(r, ".housekeeper"));
  const f = join(r, ".housekeeper", "safeguards.json");
  writeFileSync(f, "{");
  assert.throws(() => loadSafeguards(r), (e) => e.name === "SafeguardsError" && e.message.includes(f));
  writeFileSync(f, "{}");
  assert.throws(() => loadSafeguards(r), (e) => e.name === "SafeguardsError" && e.message.includes(f));
  rmSync(r, { recursive: true });
});

test("cli sensitive prints JSON map", () => {
  const r = spawnSync("node", [cli, "sensitive", "--root", root, "app/billing/a.py", "app/users.py"], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.stdout), { "app/billing/a.py": ["billing"], "app/users.py": [] });
});

test("cli exits 2 outside a project", () => {
  const cwd = mkdtempSync(join(tmpdir(), "cc-cwd-"));
  const r = spawnSync("node", [cli, "sensitive", "x"], { encoding: "utf8", cwd });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not a housekeeper project/);
  rmSync(cwd, { recursive: true });
});

test("matchSensitive resolves symlinks (symlinked root, real root, in-repo link)", async () => {
  const { symlinkSync, realpathSync } = await import("node:fs");
  const link = join(tmpdir(), `cc-link-${process.pid}`);
  symlinkSync(root, link);
  const real = realpathSync(root);
  try {
    assert.deepEqual(matchSensitive(link, join(real, "app/billing/new.py"), sg()), ["billing"]);
    assert.deepEqual(matchSensitive(real, join(link, "app/billing/new.py"), sg()), ["billing"]);
    assert.deepEqual(matchSensitive(link, join(link, "app/billing/charge.py"), sg()), ["billing"]);
    // symlink inside the repo pointing into a sensitive dir
    symlinkSync(join(root, "app", "billing"), join(root, "innocent"));
    assert.deepEqual(matchSensitive(root, "innocent/x.py", sg()), ["billing"]);
    assert.deepEqual(matchSensitive(root, "/elsewhere/x.py", sg()), []);
  } finally {
    rmSync(link);
    rmSync(join(root, "innocent"), { force: true });
  }
});

test("loadSafeguards rejects malformed areas with SafeguardsError and path", () => {
  const r = mkdtempSync(join(tmpdir(), "cc-mal-"));
  mkdirSync(join(r, ".housekeeper"));
  const f = join(r, ".housekeeper", "safeguards.json");
  const bad = [null, 5, [], {paths: [], brief: "b"}, {id: "", paths: [], brief: "b"}, {id: "a", paths: "x", brief: "b"}, {id: "a", paths: [1], brief: "b"}, {id: "a", paths: [], brief: 3}, {id: "a", paths: [], brief: []}, {id: "a", paths: [], brief: ["docs/a.md", 3]}];
  for (const a of bad) {
    writeFileSync(f, JSON.stringify({ areas: [a] }));
    assert.throws(() => loadSafeguards(r), (e) => e.name === "SafeguardsError" && e.message.includes(f), JSON.stringify(a));
  }
  rmSync(r, { recursive: true });
});

test("loadSafeguards accepts a list of briefs, project doc first", () => {
  const r = mkdtempSync(join(tmpdir(), "cc-briefs-"));
  mkdirSync(join(r, ".housekeeper"));
  const area = { id: "security", paths: ["app/auth/**"], brief: ["security.md", ".housekeeper/packs/auth.md"] };
  writeFileSync(join(r, ".housekeeper", "safeguards.json"), JSON.stringify({ areas: [area] }));
  assert.deepEqual(loadSafeguards(r).areas[0].brief, area.brief);
  assert.deepEqual(matchSensitive(r, "app/auth/login.py", loadSafeguards(r)), ["security"]);
  rmSync(r, { recursive: true });
});
