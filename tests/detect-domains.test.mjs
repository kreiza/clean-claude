import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadPacks, detectPacks } from "../plugins/housekeeper/skills/clean-init/scripts/packs.mjs";

const packs = loadPacks(join(dirname(fileURLToPath(import.meta.url)), "../plugins/housekeeper/skills/clean-init/packs"));
const ids = (files) => {
  const root = mkdtempSync(join(tmpdir(), "cc-domains-"));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return detectPacks(root, packs).map((p) => p.id);
};

// A backend framework in the manifest is enough, whatever the folder names (from real repos:
// nestjs-prisma-starter, spring-petclinic, golang-gin-realworld, bakerydemo).
for (const [name, files] of Object.entries({
  nestjs: { "package.json": '{"dependencies": {"@nestjs/core": "^11"}}', "src/users/users.module.ts": "" },
  spring: { "pom.xml": "<artifactId>spring-boot-starter-web</artifactId>", "src/main/java/App.java": "" },
  gin: { "go.mod": "require github.com/gin-gonic/gin v1.10.0", "users/routers.go": "" },
  django: { "requirements.txt": "Django==5.2", "manage.py": "", "blog/views.py": "" },
  express: { "package.json": '{"dependencies": {"express": "^5"}}', "src/index.ts": "" },
  axum: { "Cargo.toml": '[dependencies]\naxum = "0.8"', "src/main.rs": "" },
  "django with requirements/": { "requirements/base.txt": "Django==5.2", "blog/views.py": "" },
  aspnet: { "Api.csproj": '<Project Sdk="Microsoft.NET.Sdk.Web">', "Program.cs": "" },
})) {
  test(`backend-service is suggested for a ${name} app`, () => assert.ok(ids(files).includes("backend-service")));
}

test("a plain library is not a backend service", () => {
  assert.ok(!ids({ "pyproject.toml": '[project]\nname = "lib"\ndependencies = ["attrs"]', "src/lib/core.py": "" }).includes("backend-service"));
});
