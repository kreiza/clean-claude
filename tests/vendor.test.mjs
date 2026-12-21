import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { vendor } from "../plugins/housekeeper/skills/clean-init/scripts/vendor.mjs";

const scriptsDir = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-init/scripts/", import.meta.url));
const cli = join(scriptsDir, "cli.mjs");
const TECH = "## Idioms\nx\n## LLM anti-patterns\nx\n## When not to\nx\n## Checks\nx\n";
let packsDir;
let tmp;

function pack(name, fm, body) {
  writeFileSync(join(packsDir, `${name}.md`), `---\nid: ${name}\n${fm}\nsummary: s\n---\n${body}`);
}
const newRoot = () => mkdtempSync(join(tmp, "root-"));

before(() => {
  tmp = mkdtempSync(join(tmpdir(), "vendor-"));
  packsDir = join(tmp, "packs");
});
after(() => rmSync(tmp, { recursive: true, force: true }));

before(() => {
  mkdirSync(packsDir, { recursive: true });
  pack("python-x", "layer: technology\nkind: language\nversions: 3.x", TECH);
  pack("fastapi-x", "layer: technology\nkind: framework\nversions: 0.x\nextends: [python-x]", TECH);
  pack("other-x", "layer: technology\nkind: language\nversions: 1.x", TECH);
});

const opts = (root, ids = ["fastapi-x"]) => ({ root, packsDir, packIds: ids, scriptsDir });

test("first vendor writes packs (with ancestors) and scripts", () => {
  const root = newRoot();
  const r = vendor(opts(root));
  assert.ok(r.written.includes(".housekeeper/packs/python-x.md"));
  assert.ok(r.written.includes(".housekeeper/packs/fastapi-x.md"));
  assert.ok(r.written.includes(".housekeeper/bin/cli.mjs"));
  assert.ok(!existsSync(join(root, ".housekeeper/packs/other-x.md")));
  assert.deepEqual(r.skipped, []);
});

test(".gitignore gets the state line exactly once", () => {
  const root = newRoot();
  writeFileSync(join(root, ".gitignore"), "node_modules");
  vendor(opts(root));
  vendor(opts(root));
  const lines = readFileSync(join(root, ".gitignore"), "utf8").split("\n").filter((l) => l.trim() === ".housekeeper/.state/");
  assert.equal(lines.length, 1);
  assert.match(readFileSync(join(root, ".gitignore"), "utf8"), /^node_modules\n/);
});

test(".gitignore gets the tmp line next to the state line", () => {
  const root = newRoot();
  vendor(opts(root));
  vendor(opts(root));
  const lines = readFileSync(join(root, ".gitignore"), "utf8").split("\n").map((l) => l.trim());
  assert.equal(lines.filter((l) => l === ".housekeeper/.tmp/").length, 1);
  assert.equal(lines.filter((l) => l === ".housekeeper/.state/").length, 1);
});

test("customised file is skipped and preserved; rerun writes nothing", () => {
  const root = newRoot();
  vendor(opts(root));
  const f = join(root, ".housekeeper/packs/fastapi-x.md");
  writeFileSync(f, "edited");
  const r = vendor(opts(root));
  assert.ok(r.skipped.includes(".housekeeper/packs/fastapi-x.md"));
  assert.equal(readFileSync(f, "utf8"), "edited");
  assert.deepEqual(r.written, []);
});

test("unchanged second vendor writes nothing", () => {
  const root = newRoot();
  vendor(opts(root));
  const r = vendor(opts(root));
  assert.deepEqual(r, { written: [], skipped: [] });
});

test("unknown pack ids throw and write nothing", () => {
  const root = newRoot();
  assert.throws(() => vendor(opts(root, ["fastapi-x", "nope"])), /nope/);
  assert.ok(!existsSync(join(root, ".housekeeper")));
});

test("vendored cli runs", () => {
  const root = newRoot();
  vendor(opts(root));
  const r = spawnSync("node", [join(root, ".housekeeper/bin/cli.mjs"), "approve", "--status", "--root", root], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
});

test("cli vendor prints JSON; unknown id exits 2", () => {
  const root = newRoot();
  const ok = spawnSync("node", [cli, "vendor", "--root", root, "--packs", "fastapi-x", "--packs-dir", packsDir], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(JSON.parse(ok.stdout).written.includes(".housekeeper/packs/fastapi-x.md"));
  const bad = spawnSync("node", [cli, "vendor", "--root", root, "--packs", "zzz", "--packs-dir", packsDir], { encoding: "utf8" });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /zzz/);
});
