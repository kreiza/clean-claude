import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { validateSkills } from "../plugins/housekeeper/skills/clean-init/scripts/skills-check.mjs";
import { loadPacks, validatePacks } from "../plugins/housekeeper/skills/clean-init/scripts/packs.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = join(root, "plugins/housekeeper/skills/clean-init/scripts/cli.mjs");
let dir;

function skill(name, fm, body = "body\n", dirName = name) {
  mkdirSync(join(dir, dirName), { recursive: true });
  writeFileSync(join(dir, dirName, "SKILL.md"), `---\n${fm.replace("{name}", name)}\n---\n${body}`);
}
const GOOD = "name: {name}\ndescription: Use when testing";

before(() => {
  dir = mkdtempSync(join(tmpdir(), "skills-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

test("repo skills and packs validate", () => {
  assert.deepEqual(validateSkills(join(root, "plugins/housekeeper/skills")), []);
  assert.deepEqual(validatePacks(loadPacks(join(root, "plugins/housekeeper/skills/clean-init/packs"))), []);
});

test("valid skill passes; dir without SKILL.md is skipped", () => {
  skill("ok", GOOD);
  mkdirSync(join(dir, "scripts-only/scripts"), { recursive: true });
  assert.deepEqual(validateSkills(dir), []);
});

test("name must equal dir name", () => {
  skill("wrong", "name: other\ndescription: Use when x", "b\n", "dirname");
  assert.ok(validateSkills(dir).some((e) => e.includes("name must equal")));
});

test("description must start with Use when and be <= 1024 chars", () => {
  skill("bad-desc", "name: bad-desc\ndescription: Does things");
  skill("long-desc", `name: long-desc\ndescription: Use when ${"x".repeat(1100)}`);
  const errs = validateSkills(dir);
  assert.ok(errs.some((e) => e.includes("bad-desc") && e.includes("Use when")));
  assert.ok(errs.some((e) => e.includes("long-desc") && e.includes("1024")));
});

test("body over 300 lines fails", () => {
  skill("big", GOOD, "line\n".repeat(301));
  assert.ok(validateSkills(dir).some((e) => e.includes("big") && e.includes("300")));
});

test("broken relative links fail, existing and external pass", () => {
  skill("links", GOOD, "[a](./missing.md) [b](templates/nope.md) [c](https://x.dev) [d](#h) [e](./here.md)\n");
  writeFileSync(join(dir, "links", "here.md"), "x");
  const errs = validateSkills(dir).filter((e) => e.includes("links/"));
  assert.equal(errs.length, 2);
  assert.ok(errs.some((e) => e.includes("./missing.md")));
  assert.ok(errs.some((e) => e.includes("templates/nope.md")));
});

test("cli check-skills: exit 1 on errors, 0 when clean, 2 on missing dir", () => {
  const run = (d) => spawnSync("node", [cli, "check-skills", d], { encoding: "utf8" });
  assert.equal(run(dir).status, 1);
  assert.equal(run(join(root, "plugins/housekeeper/skills")).status, 0);
  const r = run(join(dir, "nope"));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no such directory: /);
});

test("cli check-packs exits 2 on missing dir", () => {
  const r = spawnSync("node", [cli, "check-packs", join(dir, "nope")], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no such directory: /);
});
