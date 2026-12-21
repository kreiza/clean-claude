import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, symlinkSync, existsSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseViolations, parseSarif, parseEslintJson, compareCounts, runRatchet } from "../plugins/housekeeper/skills/clean-init/scripts/ratchet.mjs";

const node = (script) => [process.execPath, "-e", script];
const one = node('console.log("a.py:1:1: E1 m"); process.exit(1)');
const two = node('console.log("a.py:1:1: E1 m\\na.py:2:1: E1 m"); process.exit(1)');
const tmp = () => mkdtempSync(join(tmpdir(), "ratchet-"));

test("parseViolations counts per file|rule and drops line numbers", () => {
  assert.deepEqual(parseViolations("app/a.py:3:1: F401 unused\napp/a.py:9:1: F401 x\nnoise"), { "app/a.py|F401": 2 });
  assert.deepEqual(parseViolations("src\\b.ts:4: no-any bad"), { "src/b.ts|no-any": 1 });
});

test("compareCounts reports added and improved", () => {
  const r = compareCounts({ "a|X": 2, "c|Z": 3 }, { "a|X": 3, "b|Y": 1, "c|Z": 1 });
  assert.deepEqual(r.added.map((a) => a.key), ["a|X", "b|Y"]);
  assert.deepEqual(r.improved.map((a) => a.key), ["c|Z"]);
});

test("update writes baseline in nested dir, then same tool passes", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "sub", "b.json");
  const u = await runRatchet({ baselinePath, cmd: one, update: true });
  assert.equal(u.code, 0);
  assert.ok(existsSync(baselinePath));
  assert.deepEqual(JSON.parse(readFileSync(baselinePath, "utf8")).counts, { "a.py|E1": 1 });
  assert.equal((await runRatchet({ baselinePath, cmd: one })).code, 0);
  rmSync(dir, { recursive: true });
});

test("new violations fail and are listed", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  await runRatchet({ baselinePath, cmd: one, update: true });
  const r = await runRatchet({ baselinePath, cmd: two });
  assert.equal(r.code, 1);
  assert.match(r.report, /a\.py\|E1/);
  const u = await runRatchet({ baselinePath, cmd: two, update: true });
  assert.equal(u.code, 0);
  assert.match(u.report, /WARNING: baseline increased/);
  rmSync(dir, { recursive: true });
});

test("improvement passes and suggests --update", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  await runRatchet({ baselinePath, cmd: two, update: true });
  const r = await runRatchet({ baselinePath, cmd: one });
  assert.equal(r.code, 0);
  assert.match(r.report, /--update/);
  rmSync(dir, { recursive: true });
});

test("crashing tool is an error, not a pass", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  const crash = node('console.error("Traceback"); process.exit(1)');
  const r = await runRatchet({ baselinePath, cmd: crash, update: true });
  assert.equal(r.code, 2);
  assert.match(r.report, /no parseable violations/);
  assert.equal(existsSync(baselinePath), false);
  rmSync(dir, { recursive: true });
});

test("spawn failure, missing baseline, corrupt baseline are errors", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  assert.equal((await runRatchet({ baselinePath, cmd: ["definitely-not-a-binary-xyz"], update: true })).code, 2);
  const missing = await runRatchet({ baselinePath, cmd: one });
  assert.equal(missing.code, 2);
  assert.match(missing.report, /--update/);
  writeFileSync(baselinePath, "{not json");
  const bad = await runRatchet({ baselinePath, cmd: one });
  assert.equal(bad.code, 2);
  assert.match(bad.report, /b\.json/);
  rmSync(dir, { recursive: true });
});

test("signal-killed tool is code 2", async () => {
  const dir = tmp();
  const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: node('process.kill(process.pid, "SIGKILL")'), update: true });
  assert.equal(r.code, 2);
  rmSync(dir, { recursive: true });
});

const sarif = (...runs) => JSON.stringify({ version: "2.1.0", runs: runs.map((results) => ({ results })) });
const res = (ruleId, uri, extra = {}) => ({ ruleId, locations: [{ physicalLocation: { artifactLocation: { uri } } }], ...extra });

test("parseSarif counts across runs with relative URIs", () => {
  const text = sarif(
    [res("G101", "pkg/a.go"), res("G101", "pkg/a.go"), res("G102", "pkg/b.go")],
    [res("CA1822", "src/X.cs")],
  );
  assert.deepEqual(parseSarif(text, "/proj"), { "pkg/a.go|G101": 2, "pkg/b.go|G102": 1, "src/X.cs|CA1822": 1 });
});

test("parseSarif handles absolute file URIs and uriBaseId", () => {
  const cwd = tmp();
  const text = sarif([
    res("R1", `file://${cwd}/src/My%20File.cs`),
    { ruleId: "R1", locations: [{ physicalLocation: { artifactLocation: { uri: "src/a.cs", uriBaseId: "SRCROOT" } } }] },
  ]);
  assert.deepEqual(parseSarif(text, cwd), { "src/My File.cs|R1": 1, "src/a.cs|R1": 1 });
});

test("parseSarif skips suppressed results and falls back to rule.id", () => {
  const text = sarif([
    res("A", "a.c", { suppressions: [{ kind: "inSource" }] }),
    res("A", "a.c", { suppressions: [] }),
    { rule: { id: "B" }, locations: res("x", "b.c").locations },
  ]);
  assert.deepEqual(parseSarif(text, "/proj"), { "a.c|A": 1, "b.c|B": 1 });
});

test("parseEslintJson counts per file and rule, fatal as eslint-fatal", () => {
  const cwd = tmp();
  const text = JSON.stringify([
    {
      filePath: `${cwd}/src/a.ts`,
      messages: [
        { ruleId: "no-unused-vars", line: 1 },
        { ruleId: "no-unused-vars", line: 4 },
        { ruleId: null, line: 1, fatal: true },
      ],
    },
  ]);
  assert.deepEqual(parseEslintJson(text, cwd), { "src/a.ts|no-unused-vars": 2, "src/a.ts|eslint-fatal": 1 });
});

test("eslint-json reads stdout only, ignoring stderr noise", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  const script = `console.log(JSON.stringify([{filePath: process.cwd()+"/a.js", messages:[{ruleId:"x"},{ruleId:"x"}]}])); console.error("warning: something"); process.exit(1)`;
  const r = await runRatchet({ baselinePath, cmd: node(script), update: true, cwd: dir, format: "eslint-json" });
  assert.equal(r.code, 0);
  const saved = JSON.parse(readFileSync(baselinePath, "utf8"));
  assert.deepEqual(saved.counts, { "a.js|x": 2 });
  assert.equal(saved.format, "eslint-json");
});

test("invalid JSON output is code 2", async () => {
  const dir = tmp();
  const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: node('console.log("not json")'), update: true, cwd: dir, format: "sarif" });
  assert.equal(r.code, 2);
  assert.match(r.report, /cannot parse sarif output/);
});

test("stale report is deleted before the run; missing report is code 2", async () => {
  const dir = tmp();
  const report = ".housekeeper/.tmp/x.sarif";
  mkdirSync(join(dir, ".housekeeper", ".tmp"), { recursive: true });
  writeFileSync(join(dir, report), sarif([res("OLD", "old.c")]));
  const script = `if (require("fs").existsSync(${JSON.stringify(report)})) { console.error("stale"); process.exit(9) } process.exit(1)`;
  const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: node(script), update: true, cwd: dir, format: "sarif", report });
  assert.equal(r.code, 2);
  assert.match(r.report, /no report written/);
  assert.doesNotMatch(r.report, /stale/);
});

test("report file is parsed and compared", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  const report = ".housekeeper/.tmp/x.sarif";
  const doc = sarif([res("G101", "a.go")]);
  const script = `const fs=require("fs");fs.mkdirSync(".housekeeper/.tmp",{recursive:true});fs.writeFileSync(${JSON.stringify(report)}, ${JSON.stringify(doc)});process.exit(1)`;
  const args = { baselinePath, cmd: node(script), cwd: dir, format: "sarif", report };
  assert.equal((await runRatchet({ ...args, update: true })).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(baselinePath, "utf8")).counts, { "a.go|G101": 1 });
  assert.equal((await runRatchet(args)).code, 0);
});

test("unknown format is code 2", async () => {
  const dir = tmp();
  const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: one, update: true, cwd: dir, format: "xml" });
  assert.equal(r.code, 2);
  assert.match(r.report, /unknown format/);
});

// ---- fix round 1 ----
test("report outside .housekeeper/.tmp is refused and nothing is deleted", async () => {
  const dir = tmp();
  mkdirSync(join(dir, "src"));
  writeFileSync(join(dir, "src", "main.py"), "keep");
  const outside = join(tmp(), "victim");
  writeFileSync(outside, "keep");
  const baselinePath = join(dir, "b.json");
  for (const report of [outside, "src/main.py", ".housekeeper/.tmp/../x", "../x", ".housekeeper/.tmp", baselinePath]) {
    const r = await runRatchet({ baselinePath, cmd: one, update: true, cwd: dir, format: "sarif", report });
    assert.equal(r.code, 2, report);
    assert.match(r.report, /report must be under \.housekeeper\/\.tmp/);
  }
  assert.equal(readFileSync(outside, "utf8"), "keep");
  assert.equal(readFileSync(join(dir, "src", "main.py"), "utf8"), "keep");
  assert.equal(existsSync(baselinePath), false);
});

test("ESLint filePath is not percent-decoded; SARIF ./ prefix is normalised", () => {
  const cwd = tmp();
  assert.deepEqual(parseEslintJson(JSON.stringify([{ filePath: `${cwd}/a%20b.js`, messages: [{ ruleId: "r" }] }]), cwd), { "a%20b.js|r": 1 });
  assert.deepEqual(parseSarif(sarif([res("R", "./src/a.c")]), "/proj"), { "src/a.c|R": 1 });
});

test("SARIF without a runs array is a parse failure", async () => {
  assert.throws(() => parseSarif("{}", "/proj"));
  const dir = tmp();
  const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: node('console.log("{}")'), update: true, cwd: dir, format: "sarif" });
  assert.equal(r.code, 2);
  assert.match(r.report, /cannot parse sarif output/);
});

test("JSON format: tool killed by a signal is code 2 even if output parses", { skip: process.platform === "win32" }, async () => {
  const dir = tmp();
  const script = 'console.log("[]"); setTimeout(() => process.kill(process.pid, "SIGKILL"), 50)';
  const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: node(script), update: true, cwd: dir, format: "eslint-json" });
  assert.equal(r.code, 2);
  assert.match(r.report, /killed by SIGKILL/);
});

test("comparing against a baseline recorded with another format is code 2", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  assert.equal((await runRatchet({ baselinePath, cmd: one, update: true, cwd: dir })).code, 0);
  const script = 'console.log("[]")';
  const r = await runRatchet({ baselinePath, cmd: node(script), cwd: dir, format: "eslint-json" });
  assert.equal(r.code, 2);
  assert.match(r.report, /baseline was recorded with format lines/);
  writeFileSync(baselinePath, JSON.stringify({ cmd: [], counts: {} }));
  assert.equal((await runRatchet({ baselinePath, cmd: node(script), cwd: dir, format: "eslint-json" })).code, 2);
  assert.equal((await runRatchet({ baselinePath, cmd: node(script), cwd: dir })).code, 0); // missing format counts as lines
});

test("CLI: ratchet --format eslint-json --update records the format", async () => {
  const { main } = await import("../plugins/housekeeper/skills/clean-init/scripts/cli.mjs");
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  const script = 'console.log(JSON.stringify([{filePath:process.cwd()+"/a.js",messages:[{ruleId:"x"}]}])); process.exit(1)';
  const code = await main(["ratchet", "--baseline", baselinePath, "--format", "eslint-json", "--update", "--", ...node(script)]);
  assert.equal(code, 0);
  const saved = JSON.parse(readFileSync(baselinePath, "utf8"));
  assert.equal(saved.format, "eslint-json");
  assert.deepEqual(saved.counts, { "a.js|x": 1 });
});

// ---- fix round 2: symlink confinement ----
const skipWin = { skip: process.platform === "win32" };
const refused = async (dir, report) => {
  const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: one, update: true, cwd: dir, format: "sarif", report });
  assert.equal(r.code, 2, report);
  assert.match(r.report, /report must be under \.housekeeper\/\.tmp/);
};

test("symlinked dir inside .tmp is refused and the victim survives", skipWin, async () => {
  const dir = tmp();
  const outside = tmp();
  writeFileSync(join(outside, "victim"), "keep");
  mkdirSync(join(dir, ".housekeeper", ".tmp"), { recursive: true });
  symlinkSync(outside, join(dir, ".housekeeper", ".tmp", "link"));
  await refused(dir, ".housekeeper/.tmp/link/victim");
  assert.equal(readFileSync(join(outside, "victim"), "utf8"), "keep");
});

test(".tmp itself a symlink is refused and the victim survives", skipWin, async () => {
  const dir = tmp();
  const outside = tmp();
  writeFileSync(join(outside, "victim"), "keep");
  mkdirSync(join(dir, ".housekeeper"));
  symlinkSync(outside, join(dir, ".housekeeper", ".tmp"));
  await refused(dir, ".housekeeper/.tmp/victim");
  assert.equal(readFileSync(join(outside, "victim"), "utf8"), "keep");
});

test("report that is itself a symlink to an outside file is refused", skipWin, async () => {
  const dir = tmp();
  const target = join(tmp(), "target");
  writeFileSync(target, "keep");
  mkdirSync(join(dir, ".housekeeper", ".tmp"), { recursive: true });
  symlinkSync(target, join(dir, ".housekeeper", ".tmp", "x.sarif"));
  await refused(dir, ".housekeeper/.tmp/x.sarif");
  assert.equal(readFileSync(target, "utf8"), "keep");
});

test("normal nested report path still works with real dirs", skipWin, async () => {
  const dir = tmp();
  mkdirSync(join(dir, ".housekeeper", ".tmp"), { recursive: true });
  const doc = sarif([res("G1", "a.go")]);
  const script = `require("fs").mkdirSync(".housekeeper/.tmp/sub",{recursive:true});require("fs").writeFileSync(".housekeeper/.tmp/sub/x.sarif", ${JSON.stringify(doc)})`;
  const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: node(script), update: true, cwd: dir, format: "sarif", report: ".housekeeper/.tmp/sub/x.sarif" });
  assert.equal(r.code, 0, r.report);
});

test("relative baselinePath equal to report is refused", async () => {
  const dir = tmp();
  const r = await runRatchet({ baselinePath: ".housekeeper/.tmp/x", cmd: one, update: true, cwd: dir, format: "sarif", report: ".housekeeper/.tmp/x" });
  assert.equal(r.code, 2);
  assert.match(r.report, /differ from the baseline/);
});

// ---- final review fixes ----
test("C1: --update refuses to re-record a baseline under another format", async () => {
  const dir = tmp();
  const baselinePath = join(dir, "b.json");
  assert.equal((await runRatchet({ baselinePath, cmd: node('console.log("[]")'), update: true, cwd: dir, format: "eslint-json" })).code, 0);
  const r = await runRatchet({ baselinePath, cmd: one, update: true, cwd: dir });
  assert.equal(r.code, 2);
  assert.match(r.report, /recorded with format eslint-json/);
  assert.match(r.report, /--format eslint-json/);
  assert.equal(JSON.parse(readFileSync(baselinePath, "utf8")).format, "eslint-json", "baseline untouched");
  // same format re-records fine
  assert.equal((await runRatchet({ baselinePath, cmd: node('console.log("[]")'), update: true, cwd: dir, format: "eslint-json" })).code, 0);
  rmSync(dir, { recursive: true });
});

test("F4: report with format lines is refused", async () => {
  const dir = tmp();
  for (const format of [undefined, "lines"]) {
    const r = await runRatchet({ baselinePath: join(dir, "b.json"), cmd: one, update: true, cwd: dir, format, report: ".housekeeper/.tmp/x.txt" });
    assert.equal(r.code, 2);
    assert.match(r.report, /report.*only with --format sarif or eslint-json/);
  }
  assert.equal(existsSync(join(dir, "b.json")), false);
  rmSync(dir, { recursive: true });
});

test("F3: parseSarif skips non-failing results (kind pass/notApplicable/informational, level none)", () => {
  const text = sarif([
    res("A", "a.c"),
    res("A", "a.c", { kind: "fail" }),
    res("A", "a.c", { kind: "pass" }),
    res("A", "a.c", { kind: "notApplicable" }),
    res("A", "a.c", { kind: "informational" }),
    res("A", "a.c", { level: "none" }),
    res("A", "a.c", { level: "note" }),
  ]);
  assert.deepEqual(parseSarif(text, "/proj"), { "a.c|A": 3 });
});
