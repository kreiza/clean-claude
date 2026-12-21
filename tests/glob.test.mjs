import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { matchGlob, toPosix, walkFiles } from "../plugins/housekeeper/skills/clean-init/scripts/glob.mjs";

// A temp copy: other test files read the shared fixture in parallel processes.
let fixture;

before(() => {
  fixture = mkdtempSync(join(tmpdir(), "cc-glob-"));
  cpSync(fileURLToPath(new URL("./fixtures/fastapi-billing/", import.meta.url)), fixture, { recursive: true });
  const nm = join(fixture, "node_modules");
  mkdirSync(nm, { recursive: true });
  writeFileSync(join(nm, "ignored.txt"), "x");
});
after(() => rmSync(fixture, { recursive: true, force: true }));

test("matchGlob", () => {
  assert.equal(matchGlob("app/billing/x.py", "app/billing/**"), true);
  assert.equal(matchGlob("app/billing.py", "app/billing/**"), false);
  assert.equal(matchGlob("a/b/c.py", "**/*.py"), true);
  assert.equal(matchGlob("c.py", "**/*.py"), true);
  assert.equal(matchGlob("a/c.py", "*.py"), false);
  assert.equal(matchGlob("a.py", "?.py"), true);
  assert.equal(matchGlob("ab.py", "?.py"), false);
  assert.equal(matchGlob("app/routers/billing.py", "**/billing*"), true);
});

test("toPosix", () => assert.equal(toPosix("app\\billing\\x.py"), "app/billing/x.py"));

test("walkFiles skips SKIP_DIRS, is sorted, honours maxDepth", () => {
  const all = walkFiles(fixture);
  assert.ok(!all.some((f) => f.includes("node_modules")));
  assert.ok(all.includes("app/routers/billing.py"));
  assert.deepEqual(all, [...all].sort());
  const shallow = walkFiles(fixture, { maxDepth: 2 });
  assert.ok(shallow.includes("pyproject.toml") && shallow.includes("app/main.py"));
  assert.ok(!shallow.includes("app/routers/billing.py"));
  assert.ok(walkFiles(fixture, { maxDepth: 3 }).includes("app/routers/billing.py"));
});
