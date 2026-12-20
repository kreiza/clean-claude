import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, existsSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseViolations, compareCounts, runRatchet } from "../skills/clean-init/scripts/ratchet.mjs";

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
