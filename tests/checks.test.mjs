import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadChecks, runChecks } from "../plugins/housekeeper/skills/clean-init/scripts/checks.mjs";
import { main } from "../plugins/housekeeper/skills/clean-init/scripts/cli.mjs";

const node = (script) => [process.execPath, "-e", script];
function project(checks) {
  const root = mkdtempSync(join(tmpdir(), "checks-"));
  mkdirSync(join(root, ".housekeeper"));
  if (checks !== undefined) {
    writeFileSync(join(root, ".housekeeper", "checks.json"), typeof checks === "string" ? checks : JSON.stringify({ checks }));
  }
  return root;
}

test("missing checks.json yields []", () => {
  const root = project();
  assert.deepEqual(loadChecks(root), []);
  rmSync(root, { recursive: true });
});

test("malformed checks.json throws naming the file", () => {
  for (const bad of ["{nope", '{"checks":{}}', '{"checks":[{"cmd":["x"]}]}', '{"checks":[{"name":"a","cmd":[]}]}', '{"checks":[{"name":"a","cmd":[1]}]}']) {
    const root = project(bad);
    assert.throws(() => loadChecks(root), /checks\.json/);
    rmSync(root, { recursive: true });
  }
});

test("loadChecks validates format and report", () => {
  const base = { name: "a", cmd: ["x"], baseline: "b.json" };
  for (const extra of [{ format: "xml" }, { report: 5 }, { report: "/abs/x.sarif" }, { report: "../x.sarif" }, { report: "a/../../x" }, { report: "src/main.py" }, { report: ".housekeeper/.tmp/../x" }]) {
    const root = project([{ ...base, ...extra }]);
    assert.throws(() => loadChecks(root), /checks\.json/);
    rmSync(root, { recursive: true });
  }
  const root = project([{ ...base, format: "sarif", report: ".housekeeper/.tmp/x.sarif" }]);
  assert.equal(loadChecks(root).length, 1);
  rmSync(root, { recursive: true });
});

test("run-checks passes format to the ratchet", async () => {
  const script = 'console.log(JSON.stringify([{filePath:process.cwd()+"/a.js",messages:[{ruleId:"x"}]}])); process.exit(1)';
  const root = project([{ name: "es", cmd: node(script), baseline: ".housekeeper/b.json", format: "eslint-json" }]);
  writeFileSync(join(root, ".housekeeper", "b.json"), JSON.stringify({ cmd: [], format: "eslint-json", counts: { "a.js|x": 1 } }));
  const r = await runChecks(root);
  assert.equal(r.code, 0, r.report);
  rmSync(root, { recursive: true });
});

test("plain checks: pass and fail, max code, ordered report", async () => {
  const root = project([
    { name: "ok", cmd: node("process.exit(0)") },
    { name: "bad", cmd: node("process.exit(3)") },
  ]);
  const r = await runChecks(root);
  assert.equal(r.code, 1);
  assert.match(r.report, /PASS ok[\s\S]*FAIL bad/);
  rmSync(root, { recursive: true });
});

test("checks run with cwd=root; spawn failure is ERROR (2)", async () => {
  const root = project([
    { name: "cwd", cmd: node(`process.exit(process.cwd() === require("fs").realpathSync(${JSON.stringify(process.cwd())}) ? 5 : 0)`) },
    { name: "gone", cmd: ["definitely-not-a-binary-xyz"] },
  ]);
  const r = await runChecks(root);
  assert.equal(r.code, 2);
  assert.match(r.report, /PASS cwd/);
  assert.match(r.report, /ERROR gone/);
  rmSync(root, { recursive: true });
});

test("ratchet check via baseline path relative to root", async () => {
  const root = project([{ name: "lint", cmd: node('console.log("a.py:1:1: E1 m"); process.exit(1)'), baseline: ".housekeeper/b.json" }]);
  assert.equal((await runChecks(root)).code, 2);
  writeFileSync(join(root, ".housekeeper", "b.json"), JSON.stringify({ cmd: [], counts: { "a.py|E1": 1 } }));
  const r = await runChecks(root);
  assert.equal(r.code, 0);
  assert.match(r.report, /PASS lint/);
  rmSync(root, { recursive: true });
});

test("CLI: run-checks and ratchet exit codes", async () => {
  const root = project("{nope");
  assert.equal(await main(["run-checks", "--root", root]), 2);
  rmSync(root, { recursive: true });
  assert.equal(await main(["ratchet", "--baseline", "x.json"]), 2);
  assert.equal(await main(["ratchet", "--baseline", "x.json", "--"]), 2);
});

test("run-checks: missing checks.json is exit 2, empty list is exit 0", async () => {
  const root = project();
  const r = await runChecks(root);
  assert.equal(r.code, 2);
  assert.match(r.report, /no checks configured \(.*checks\.json\)/);
  rmSync(root, { recursive: true });
  const empty = project([]);
  const e = await runChecks(empty);
  assert.equal(e.code, 0);
  assert.match(e.report, /0 checks configured/);
  rmSync(empty, { recursive: true });
});

test("CLI run-checks: --root without .housekeeper exits 2", async () => {
  const dir = mkdtempSync(join(tmpdir(), "noroot-"));
  assert.equal(await main(["run-checks", "--root", dir]), 2);
  assert.equal(await main(["run-checks", "--root", join(dir, "typo")]), 2);
  rmSync(dir, { recursive: true });
});

test("CLI ratchet: unwritable baseline path exits 2, not an unhandled throw", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rw-"));
  const file = join(dir, "afile");
  writeFileSync(file, "x");
  const code = await main(["ratchet", "--baseline", join(file, "sub", "b.json"), "--update", "--", process.execPath, "-e", 'console.log("a.py:1:1: E1 m")']);
  assert.equal(code, 2);
  rmSync(dir, { recursive: true });
});

// ---- final review fixes ----
test("I2: loadChecks rejects duplicate names and duplicate baseline paths", () => {
  const cases = [
    [{ name: "eslint", cmd: ["a"] }, { name: "eslint", cmd: ["b"] }],
    [{ name: "a", cmd: ["a"], baseline: ".housekeeper/baselines/x.json" }, { name: "b", cmd: ["b"], baseline: "./.housekeeper/baselines/x.json" }],
  ];
  for (const checks of cases) {
    const root = project(checks);
    assert.throws(() => loadChecks(root), /checks\.json: .*duplicate/);
    rmSync(root, { recursive: true });
  }
  const ok = project([{ name: "eslint-web", cmd: ["a"], baseline: ".housekeeper/baselines/eslint-web.json" }, { name: "eslint-admin", cmd: ["b"], baseline: ".housekeeper/baselines/eslint-admin.json" }]);
  assert.equal(loadChecks(ok).length, 2);
  rmSync(ok, { recursive: true });
});

test("F4: loadChecks rejects report when format is lines or missing", () => {
  for (const format of [undefined, "lines"]) {
    const root = project([{ name: "a", cmd: ["x"], baseline: "b.json", format, report: ".housekeeper/.tmp/x.txt" }]);
    assert.throws(() => loadChecks(root), /checks\.json: .*"report" needs "format" sarif or eslint-json/);
    rmSync(root, { recursive: true });
  }
});
