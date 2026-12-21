import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadPacks, detectPacks } from "../plugins/housekeeper/skills/clean-init/scripts/packs.mjs";
import { detect, detectIds } from "./helpers/temp-repo.mjs";

const packsDir = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-init/packs/", import.meta.url));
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
  assert.deepEqual(ids, ["auth", "billing", "deploy", "migrations", "personal-data"]);
});

test("a repo with a Jenkinsfile and production values gets deploy suggested", () => {
  const deploy = detect({
    Jenkinsfile: "pipeline {}\n",
    "deploy/kubernetes/values/production/x.yaml": "replicas: 2\n",
  }).find((d) => d.id === "deploy");
  assert.deepEqual(deploy, { id: "deploy", layer: "area", path: "areas/deploy.md", suggested: true });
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

test("a frontend-only package does not get backend-service", () => {
  assert.ok(!detectIds({ "package.json": "{}", "src/App.tsx": "" }).includes("backend-service"));
});

test("an Express + Prisma service applies typescript, express and prisma but not nestjs", () => {
  const ids = detectIds({
    "package.json": '{"dependencies":{"express":"^5.0.0","@prisma/client":"^6.0.0"}}',
    "src/routes/a.ts": "",
  });
  for (const id of ["typescript", "express", "prisma", "backend-service"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("nestjs"));
});

test("a NestJS service applies nestjs and typescript but not express", () => {
  const ids = detectIds({ "package.json": '{"dependencies":{"@nestjs/core":"^11.0.0"}}' });
  for (const id of ["nestjs", "typescript"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("express"));
});

test("a monorepo with an Express api and a Next.js web app applies backend and frontend packs", () => {
  const ids = detectIds({
    "api/package.json": '{"dependencies":{"express":"^5.0.0"}}',
    "api/src/routes/a.ts": "",
    "web/package.json": '{"dependencies":{"next":"^16.0.0","react":"^19.0.0"}}',
    "web/app/page.tsx": "",
  });
  for (const id of ["express", "react", "nextjs", "backend-service", "frontend-app"]) assert.ok(ids.includes(id), id);
});

test("a Vue app applies vue and frontend-app but not react", () => {
  const ids = detectIds({ "package.json": '{"dependencies":{"vue":"^3.5.0"}}', "src/App.vue": "" });
  for (const id of ["vue", "frontend-app"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("react"));
});

test("a Django project applies django and python but not flask or fastapi", () => {
  const ids = detectIds({ "pyproject.toml": '[project]\ndependencies = ["django>=5.2"]\n', "manage.py": "" });
  for (const id of ["django", "python"]) assert.ok(ids.includes(id), id);
  for (const id of ["flask", "fastapi"]) assert.ok(!ids.includes(id), id);
});

test("a Flask project applies flask", () => {
  assert.ok(detectIds({ "requirements.txt": "flask==3.1\n" }).includes("flask"));
});

test("a Kotlin Spring Boot Gradle build applies kotlin, java and spring-boot, and java stays on .java files", () => {
  const found = detect({
    "build.gradle.kts": 'plugins { kotlin("jvm") version "2.5.0"; id("org.springframework.boot") version "4.2.1" }\n',
    "src/main/kotlin/App.kt": "",
  });
  const ids = found.map((d) => d.id);
  for (const id of ["kotlin", "java", "spring-boot"]) assert.ok(ids.includes(id), id);
  assert.deepEqual(found.find((d) => d.id === "java")?.applies, ["**/*.java"]);
});

test("a Maven build with spring-boot-starter-data-jpa applies java and jpa-hibernate but not kotlin", () => {
  const ids = detectIds({ "pom.xml": "<project><artifactId>spring-boot-starter-data-jpa</artifactId></project>" });
  for (const id of ["java", "jpa-hibernate"]) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes("kotlin"));
});

test("an ASP.NET Core project referencing EF Core applies csharp, aspnet-core and ef-core", () => {
  const ids = detectIds({
    "src/Api/Api.csproj": '<Project Sdk="Microsoft.NET.Sdk.Web"><ItemGroup><PackageReference Include="Microsoft.EntityFrameworkCore" /></ItemGroup></Project>',
  });
  for (const id of ["csharp", "aspnet-core", "ef-core"]) assert.ok(ids.includes(id), id);
});

test("a plain .NET class library applies csharp but not aspnet-core", () => {
  const ids = detectIds({ "Lib/Lib.csproj": '<Project Sdk="Microsoft.NET.Sdk"></Project>' });
  assert.ok(ids.includes("csharp"));
  assert.ok(!ids.includes("aspnet-core"));
});

test("a Go module requiring chi applies go and go-http", () => {
  const ids = detectIds({ "go.mod": "module x\n\nrequire github.com/go-chi/chi/v5 v5.2.0\n" });
  for (const id of ["go", "go-http"]) assert.ok(ids.includes(id), id);
});

test("a Cargo package applies rust and not go", () => {
  const ids = detectIds({ "Cargo.toml": '[package]\nname = "x"\n' });
  assert.ok(ids.includes("rust"));
  assert.ok(!ids.includes("go"));
});

const suggestedOf = (found, layer) => found.filter((d) => d.layer === layer && d.suggested).map((d) => d.id);

test("fastapi-billing suggests exactly backend-service and billing, with no false positives from the newer domain and area packs", () => {
  assert.deepEqual(suggestedOf(detected(), "domain"), ["backend-service"]);
  assert.deepEqual(suggestedOf(detected(), "area"), ["billing"]);
});

const domainFixtures = {
  game: { "project.godot": "config_version=5\n" },
  "systems-embedded": { "platformio.ini": "[env:uno]\nplatform = atmelavr\n" },
  "cli-tool": { "pyproject.toml": '[project]\ndependencies = ["typer"]\n' },
  "data-pipeline": { "dags/etl.py": "" },
  "personal-data": { "app/patients/views.py": "" },
};

for (const [id, files] of Object.entries(domainFixtures)) {
  test(`a repo with ${Object.keys(files)[0]} gets ${id} suggested`, () => {
    const found = detect(files).find((d) => d.id === id);
    assert.equal(found?.suggested, true);
  });
}

test("library-sdk loads but is never detected", () => {
  const sdk = loadPacks(packsDir).find((p) => p.id === "library-sdk");
  assert.equal(sdk?.layer, "domain");
  assert.ok(!detected().some((d) => d.id === "library-sdk"));
  for (const files of Object.values(domainFixtures)) assert.ok(!detectIds(files).includes("library-sdk"));
});

test("a plain Rust crate gets neither game nor systems-embedded", () => {
  const ids = detectIds({ "Cargo.toml": '[package]\nname = "x"\n\n[dependencies]\nserde = "1"\ntokio = "1"\n' });
  for (const id of ["game", "systems-embedded", "cli-tool"]) assert.ok(!ids.includes(id), id);
});

test("a desktop CMake project gets no systems-embedded", () => {
  const ids = detectIds({ "CMakeLists.txt": "cmake_minimum_required(VERSION 3.28)\nproject(app CXX)\nconfigure_file(config.h.in config.h)\nadd_executable(app main.cpp)\n" });
  assert.ok(!ids.includes("systems-embedded"));
});

test("a Python web app with a scripts folder gets no cli-tool or data-pipeline", () => {
  const ids = detectIds({
    "pyproject.toml": '[project]\nname = "web"\ndependencies = ["django>=5.2"]\n',
    "scripts/seed.py": "",
    "app/views.py": "",
  });
  for (const id of ["cli-tool", "data-pipeline", "game"]) assert.ok(!ids.includes(id), id);
});

test("a React app gets no game or cli-tool", () => {
  const ids = detectIds({ "package.json": '{"name":"web","dependencies":{"react":"^19.0.0","vite":"^7.0.0"}}', "src/App.tsx": "" });
  for (const id of ["game", "cli-tool", "systems-embedded"]) assert.ok(!ids.includes(id), id);
});

test("Rust crates using bevy, embassy and clap get game, systems-embedded and cli-tool", () => {
  assert.ok(detectIds({ "Cargo.toml": '[dependencies]\nbevy = "0.17"\n' }).includes("game"));
  assert.ok(detectIds({ "fw/Cargo.toml": '[dependencies]\nembassy-executor = "0.9"\n' }).includes("systems-embedded"));
  assert.ok(detectIds({ "Cargo.toml": '[dependencies]\nclap = { version = "4", features = ["derive"] }\n' }).includes("cli-tool"));
});

test("a dbt project gets data-pipeline", () => {
  assert.ok(detectIds({ "analytics/dbt_project.yml": "name: analytics\nprofile: warehouse\n" }).includes("data-pipeline"));
});

test("health-check folders do not get personal-data", () => {
  assert.ok(!detectIds({ "go.mod": "module x\n", "internal/health/handler.go": "" }).includes("personal-data"));
  assert.ok(!detectIds({ "app/healthcheck/router.py": "" }).includes("personal-data"));
});

test("health-data folders get personal-data", () => {
  for (const f of ["src/phi/records.ts", "services/ehr/client.py", "app/fhir/mapper.py", "app/patient_records/models.py"]) {
    assert.ok(detectIds({ [f]: "" }).includes("personal-data"), f);
  }
});

test("a ClickHouse dependency does not get cli-tool, real click does", () => {
  assert.ok(!detectIds({ "pyproject.toml": '[project]\ndependencies = ["clickhouse-connect>=0.8", "clickhouse-driver"]\n' }).includes("cli-tool"));
  for (const dep of ['"click>=8.1"', '"click"', '"click ~= 8.1"']) {
    assert.ok(detectIds({ "pyproject.toml": `[project]\ndependencies = [${dep}]\n` }).includes("cli-tool"), dep);
  }
  assert.ok(detectIds({ "pyproject.toml": '[tool.poetry.dependencies]\nclick = "^8.1"\n' }).includes("cli-tool"));
});

test("a desktop CMake project using config.h macros gets no systems-embedded", () => {
  const ids = detectIds({
    "CMakeLists.txt": "project(app C)\nadd_definitions(-DHAVE_CONFIG_H)\ninclude(CMakePackageConfigHelpers)\nconfigure_package_config_file(appConfig.cmake.in appConfig.cmake INSTALL_DESTINATION lib/cmake/app)\noption(ENABLE_CONFIG_DUMP OFF)\n",
  });
  assert.ok(!ids.includes("systems-embedded"));
});

test("Zephyr and ESP-IDF projects get systems-embedded", () => {
  assert.ok(detectIds({ "app/prj.conf": "CONFIG_GPIO=y\n" }).includes("systems-embedded"));
  assert.ok(detectIds({ "CMakeLists.txt": "cmake_minimum_required(VERSION 3.22)\ninclude($ENV{IDF_PATH}/tools/cmake/project.cmake)\nproject(blink)\n" }).includes("systems-embedded"));
  assert.ok(detectIds({ "sdkconfig.defaults": "CONFIG_FREERTOS_HZ=1000\n" }).includes("systems-embedded"));
  assert.ok(detectIds({ "main/idf_component.yml": "dependencies:\n  idf: '>=5.0'\n" }).includes("systems-embedded"));
});

test("a pii folder gets personal-data", () => {
  assert.ok(detectIds({ "app/pii/models.py": "" }).includes("personal-data"));
  assert.ok(detectIds({ "src/gdpr_export/job.ts": "" }).includes("personal-data"));
});

test("CLI and pipeline needles are word-safe in Python manifests", () => {
  assert.ok(!detectIds({ "pyproject.toml": '[project]\nname = "prototyper"\n' }).includes("cli-tool"));
  assert.ok(detectIds({ "pyproject.toml": '[project]\ndependencies = ["typer-slim>=0.16"]\n' }).includes("cli-tool"));
  assert.ok(!detectIds({ "package.json": '{"name":"ui","description":"Click to copy","dependencies":{"react":"^19"}}' }).includes("cli-tool"));
  assert.ok(!detectIds({ "pyproject.toml": '[project]\ndependencies = ["jp-prefecture", "prefecture-data"]\n' }).includes("data-pipeline"));
  assert.ok(detectIds({ "pyproject.toml": '[project]\ndependencies = ["prefect>=3.4"]\n' }).includes("data-pipeline"));
});

test("an arm-none-eabi CMake toolchain file gets systems-embedded", () => {
  assert.ok(detectIds({ "cmake/arm.cmake": "set(CMAKE_C_COMPILER arm-none-eabi-gcc)\n", "CMakeLists.txt": "project(fw C)\n" }).includes("systems-embedded"));
});

test("every first-release technology from spec §7.3 has a pack", () => {
  const packs = loadPacks(packsDir);
  const ids = packs.map((p) => p.id);
  const expected = ["python", "typescript", "go", "java", "kotlin", "rust", "csharp", "fastapi", "django", "flask", "express", "nestjs", "spring-boot", "aspnet-core", "go-http", "react", "nextjs", "vue", "sqlalchemy", "pydantic", "prisma", "jpa-hibernate", "ef-core", "postgresql"];
  for (const id of expected) assert.ok(ids.includes(id), `missing pack ${id}`);
  const domains = packs.filter((p) => p.layer === "domain").map((p) => p.id).sort();
  assert.deepEqual(domains, ["backend-service", "cli-tool", "data-pipeline", "frontend-app", "game", "library-sdk", "systems-embedded"]);
});

test("I4: a Python service in a subdirectory of a polyglot repo is detected", () => {
  const ids = detectIds({
    "api/pyproject.toml": '[project]\nname = "api"\ndependencies = ["fastapi>=0.115", "sqlalchemy>=2.0"]\n',
    "api/app/main.py": "from fastapi import FastAPI\n",
    "web/package.json": '{"dependencies": {"react": "^19.0.0"}, "devDependencies": {"typescript": "^5.7.0"}}',
  });
  for (const id of ["python", "fastapi", "sqlalchemy", "typescript", "react"]) assert.ok(ids.includes(id), `missing ${id}: ${ids.join(", ")}`);
});

test("I4: requirements files in a subdirectory are detected too", () => {
  const ids = detectIds({ "services/worker/requirements-dev.txt": "flask==3.1\npydantic>=2\n" });
  for (const id of ["python", "flask", "pydantic"]) assert.ok(ids.includes(id), `missing ${id}: ${ids.join(", ")}`);
});
