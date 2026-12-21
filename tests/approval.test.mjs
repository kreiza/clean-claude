import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { APPROVAL_TTL_MS, APPROVAL_FILE, readApproval, writeApproval, clearApproval, isCovered } from "../plugins/housekeeper/skills/clean-init/scripts/approval.mjs";

const cli = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-init/scripts/cli.mjs", import.meta.url));
let root;
const t0 = Date.parse("2026-01-01T00:00:00Z");
before(() => {
  root = mkdtempSync(join(tmpdir(), "cc-ap-"));
  mkdirSync(join(root, ".housekeeper"));
});
after(() => rmSync(root, { recursive: true, force: true }));

test("isCovered honours areas and TTL", () => {
  const a = writeApproval(root, { plan: "p.md", areas: ["billing"] }, t0);
  assert.equal(a.approvedAt, new Date(t0).toISOString());
  assert.equal(isCovered(a, ["billing"], t0 + 1000), true);
  assert.equal(isCovered(a, ["billing"], t0 + APPROVAL_TTL_MS + 1), false);
  assert.equal(isCovered(a, ["auth"], t0), false);
  assert.equal(isCovered(a, ["billing", "auth"], t0), false);
  assert.equal(isCovered(null, [], t0), true);
  assert.equal(isCovered(null, ["billing"], t0), false);
});

test("readApproval returns null for corrupt or missing, clear removes", () => {
  writeApproval(root, { plan: "p.md", areas: ["a"] }, t0);
  assert.equal(readApproval(root).plan, "p.md");
  writeFileSync(join(root, APPROVAL_FILE), "not json");
  assert.equal(readApproval(root), null);
  writeApproval(root, { plan: "p.md", areas: ["a"] }, t0);
  clearApproval(root);
  assert.equal(readApproval(root), null);
  clearApproval(root); // idempotent
});

const run = (...a) => spawnSync("node", [cli, "approve", "--root", root, ...a], { encoding: "utf8" });

test("cli approve write/status/clear", () => {
  let r = run("--plan", "plan.md", "--areas", " billing, auth ,,");
  assert.equal(r.status, 0);
  const a = JSON.parse(r.stdout);
  assert.deepEqual(a.areas, ["billing", "auth"]);
  assert.equal(a.plan, "plan.md");
  r = run("--status");
  assert.equal(r.status, 0);
  const s = JSON.parse(r.stdout);
  assert.equal(s.approval.plan, "plan.md");
  assert.equal(s.expired, false);
  assert.equal(run("--clear").status, 0);
  assert.deepEqual(JSON.parse(run("--status").stdout), { approval: null, expired: false });
});

test("cli approve requires --plan and --areas", () => {
  assert.equal(run("--plan", "p.md").status, 2);
  assert.equal(run("--areas", "a").status, 2);
  assert.equal(run("--plan", "p.md", "--areas", " , ").status, 2);
});

test("a future approvedAt beyond 60s of clock skew counts as expired", () => {
  const now = Date.now();
  const future = (ms) => ({ plan: "p.md", areas: ["billing"], approvedAt: new Date(now + ms).toISOString() });
  assert.equal(isCovered(future(3_600_000), ["billing"], now), false);
  assert.equal(isCovered(future(30_000), ["billing"], now), true);
  writeFileSync(join(root, APPROVAL_FILE), JSON.stringify(future(3_600_000)));
  assert.equal(JSON.parse(run("--status").stdout).expired, true);
  clearApproval(root);
});

test("cli approve rejects area ids not in safeguards.json", () => {
  const sg = join(root, ".housekeeper", "safeguards.json");
  writeFileSync(sg, JSON.stringify({ areas: [{ id: "billing", paths: ["app/billing/**"], brief: "b.md" }] }));
  try {
    clearApproval(root);
    const r = run("--plan", "p.md", "--areas", "billing,bilng,auth");
    assert.equal(r.status, 2);
    assert.match(r.stderr, /unknown area id\(s\): bilng, auth/);
    assert.equal(existsSync(join(root, APPROVAL_FILE)), false);
    assert.equal(run("--plan", "p.md", "--areas", "billing").status, 0);
  } finally {
    rmSync(sg, { force: true });
    clearApproval(root);
  }
});
