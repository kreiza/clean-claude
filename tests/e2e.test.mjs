import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scripts = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-init/scripts/", import.meta.url));
const fixture = fileURLToPath(new URL("./fixtures/fastapi-billing/", import.meta.url));
let root;

const node = (script, args, input) =>
  spawnSync(process.execPath, [script, ...args], { encoding: "utf8", input, cwd: root });
const hookEdit = (script) =>
  node(script, ["pre-tool-use"], JSON.stringify({
    cwd: root,
    tool_name: "Edit",
    tool_input: { file_path: join(root, "app/routers/billing.py") },
  }));

before(() => {
  root = mkdtempSync(join(tmpdir(), "cc-e2e-"));
  cpSync(fixture, root, { recursive: true });
});
after(() => rmSync(root, { recursive: true, force: true }));

test("detect -> vendor -> deny -> approve -> allow -> run-checks", () => {
  const detect = node(join(scripts, "cli.mjs"), ["detect", "--root", root]);
  assert.equal(detect.status, 0, detect.stderr);
  const ids = JSON.parse(detect.stdout).packs.map((p) => p.id);
  for (const id of ["fastapi", "sqlalchemy", "billing"]) assert.ok(ids.includes(id), `detect missing ${id}`);

  const vendored = node(join(scripts, "cli.mjs"), [
    "vendor", "--root", root, "--packs", "principles,backend-service,fastapi,sqlalchemy,pydantic,billing",
  ]);
  assert.equal(vendored.status, 0, vendored.stderr);
  assert.ok(existsSync(join(root, ".housekeeper/bin/cli.mjs")));
  assert.ok(existsSync(join(root, ".housekeeper/packs/python.md")), "python pulled in via extends");

  writeFileSync(
    join(root, ".housekeeper/safeguards.json"),
    JSON.stringify({ areas: [{ id: "billing", paths: ["app/routers/billing.py"], brief: ".housekeeper/packs/billing.md" }] }),
  );
  const vendoredHook = join(root, ".housekeeper/bin/hook.mjs");

  const denied = hookEdit(join(scripts, "hook.mjs"));
  assert.equal(denied.status, 0, denied.stderr);
  assert.match(denied.stdout, /"deny"/);

  writeFileSync(join(root, "p.md"), "# plan\nbilling review done\n");
  const approved = node(join(root, ".housekeeper/bin/cli.mjs"), ["approve", "--plan", "p.md", "--areas", "billing", "--root", root]);
  assert.equal(approved.status, 0, approved.stderr);
  const allowed = hookEdit(vendoredHook);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(allowed.stdout, "");

  writeFileSync(
    join(root, ".housekeeper/checks.json"),
    JSON.stringify({ checks: [{ name: "noop", cmd: [process.execPath, "-e", "process.exit(0)"] }] }),
  );
  const checks = node(join(root, ".housekeeper/bin/cli.mjs"), ["run-checks", "--root", root]);
  assert.equal(checks.status, 0, checks.stdout + checks.stderr);
});
