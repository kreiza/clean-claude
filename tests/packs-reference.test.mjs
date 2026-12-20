import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPacks, detectPacks } from "../skills/clean-init/scripts/packs.mjs";
import { detectIds } from "./helpers/temp-repo.mjs";

const packsDir = fileURLToPath(new URL("../skills/clean-init/packs/", import.meta.url));
const fixture = fileURLToPath(new URL("./fixtures/fastapi-billing/", import.meta.url));
const detected = () => detectPacks(fixture, loadPacks(packsDir));
const byId = (id) => detected().find((d) => d.id === id);

test("fastapi-billing applies universal principles", () => {
  assert.deepEqual(byId("principles"), { id: "principles", layer: "universal", path: "universal/principles.md", suggested: false });
});

test("fastapi-billing suggests the backend-service domain", () => {
  assert.equal(byId("backend-service")?.suggested, true);
});

test("fastapi-billing applies the Python backend technology packs in composition order", () => {
  const tech = detected().filter((d) => d.layer === "technology");
  assert.deepEqual(
    tech.map((d) => d.id),
    ["postgresql", "python", "fastapi", "pydantic", "sqlalchemy"],
  );
  assert.ok(tech.every((d) => d.suggested === false));
});

test("fastapi-billing suggests the billing area but not auth", () => {
  assert.deepEqual(byId("billing"), { id: "billing", layer: "area", path: "areas/billing.md", suggested: true });
  assert.equal(byId("auth"), undefined);
});

test("area packs exist for auth, migrations and deploy", () => {
  const ids = loadPacks(packsDir).filter((p) => p.layer === "area").map((p) => p.id).sort();
  assert.deepEqual(ids, ["auth", "billing", "deploy", "migrations"]);
});

test("a repo with a Jenkinsfile and production values gets deploy suggested", () => {
  const root = mkdtempSync(join(tmpdir(), "cc-deploy-"));
  try {
    writeFileSync(join(root, "Jenkinsfile"), "pipeline {}\n");
    mkdirSync(join(root, "deploy/kubernetes/values/production"), { recursive: true });
    writeFileSync(join(root, "deploy/kubernetes/values/production/x.yaml"), "replicas: 2\n");
    const deploy = detectPacks(root, loadPacks(packsDir)).find((d) => d.id === "deploy");
    assert.deepEqual(deploy, { id: "deploy", layer: "area", path: "areas/deploy.md", suggested: true });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("fastapi-billing does not get deploy", () => {
  assert.equal(byId("deploy"), undefined);
});

test("detectPacks returns the default applies globs of a technology pack", () => {
  assert.deepEqual(byId("python")?.applies, ["**/*.py"]);
});

test("a Java Spring layout with a controller package gets backend-service", () => {
  assert.ok(detectIds({ "src/main/java/com/x/controller/A.java": "", "pom.xml": "<project/>" }).includes("backend-service"));
});

test("a Go layout with internal/handlers gets backend-service", () => {
  assert.ok(detectIds({ "internal/handlers/h.go": "", "go.mod": "module x" }).includes("backend-service"));
});
