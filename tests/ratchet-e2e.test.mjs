// C1 regression: the step-7 baseline command, as documented in clean-init/SKILL.md, followed by run-checks,
// for an eslint-json entry and a SARIF entry that writes a report file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scripts = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-init/scripts/", import.meta.url));

const eslintScript = 'console.log(JSON.stringify([{filePath:require("path").join(process.cwd(),"src/a.ts"),messages:[{ruleId:"no-restricted-imports"}]}])); process.exit(1)';
const sarifDoc = JSON.stringify({ version: "2.1.0", runs: [{ results: [{ ruleId: "G101", locations: [{ physicalLocation: { artifactLocation: { uri: "pkg/a.go" } } }] }] }] });
const sarifScript = `const fs=require("fs");fs.mkdirSync(".housekeeper/.tmp",{recursive:true});fs.writeFileSync(".housekeeper/.tmp/gosec.sarif",${JSON.stringify(sarifDoc)});process.exit(1)`;
const checks = [
  { name: "eslint", cmd: [process.execPath, "-e", eslintScript], baseline: ".housekeeper/baselines/eslint.json", format: "eslint-json" },
  { name: "gosec", cmd: [process.execPath, "-e", sarifScript], baseline: ".housekeeper/baselines/gosec.json", format: "sarif", report: ".housekeeper/.tmp/gosec.sarif" },
];

function setup() {
  const root = mkdtempSync(join(tmpdir(), "cc-ratchet-e2e-"));
  const v = spawnSync(process.execPath, [join(scripts, "cli.mjs"), "vendor", "--root", root, "--packs", "principles"], { encoding: "utf8" });
  assert.equal(v.status, 0, v.stderr);
  mkdirSync(join(root, ".housekeeper"), { recursive: true });
  writeFileSync(join(root, ".housekeeper/checks.json"), JSON.stringify({ checks }));
  return root;
}
const cli = (root, args) => spawnSync(process.execPath, [".housekeeper/bin/cli.mjs", ...args], { encoding: "utf8", cwd: root });

// `ratchet --baseline <baseline> [--format <format>] [--report <report>] [--update] -- <cmd...>`, values from the entry
const documented = (c) => [
  "ratchet", "--baseline", c.baseline,
  ...(c.format ? ["--format", c.format] : []),
  ...(c.report ? ["--report", c.report] : []),
  "--update", "--", ...c.cmd,
];

test("documented ratchet --update then run-checks passes for eslint-json and SARIF-with-report entries", () => {
  const root = setup();
  try {
    for (const c of checks) {
      const r = cli(root, documented(c));
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /baseline written: .* \(1 keys\)/);
      assert.equal(JSON.parse(readFileSync(join(root, c.baseline), "utf8")).format, c.format);
    }
    const run = cli(root, ["run-checks"]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /PASS eslint\nPASS gosec/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("ratchet takes format and report from the checks.json entry when the flags are left out", () => {
  const root = setup();
  try {
    for (const c of checks) {
      const r = cli(root, ["ratchet", "--baseline", c.baseline, "--update", "--", ...c.cmd]);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.equal(JSON.parse(readFileSync(join(root, c.baseline), "utf8")).format, c.format);
    }
    const run = cli(root, ["run-checks"]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("ratchet refuses flags that contradict the checks.json entry", () => {
  const root = setup();
  try {
    const [eslint, gosec] = checks;
    const wrongFormat = cli(root, ["ratchet", "--baseline", eslint.baseline, "--format", "lines", "--update", "--", ...eslint.cmd]);
    assert.equal(wrongFormat.status, 2);
    assert.match(wrongFormat.stderr, /--format lines contradicts checks\.json entry "eslint" \(format eslint-json\)/);
    const wrongReport = cli(root, ["ratchet", "--baseline", gosec.baseline, "--format", "sarif", "--report", ".housekeeper/.tmp/other.sarif", "--update", "--", ...gosec.cmd]);
    assert.equal(wrongReport.status, 2);
    assert.match(wrongReport.stderr, /--report .*contradicts checks\.json entry "gosec"/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
