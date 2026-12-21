import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSafeguards } from "../plugins/housekeeper/skills/clean-init/scripts/safeguards.mjs";
import { loadChecks } from "../plugins/housekeeper/skills/clean-init/scripts/checks.mjs";

const templates = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-init/templates/", import.meta.url));
const read = (name) => readFileSync(join(templates, name), "utf8");
let root;

before(() => {
  root = mkdtempSync(join(tmpdir(), "cc-tpl-"));
  mkdirSync(join(root, ".housekeeper"));
});
after(() => rmSync(root, { recursive: true, force: true }));

test("safeguards.json template passes loadSafeguards", () => {
  copyFileSync(join(templates, "safeguards.json"), join(root, ".housekeeper", "safeguards.json"));
  const { areas } = loadSafeguards(root);
  assert.ok(areas.length > 0);
});

test("checks.json template passes loadChecks", () => {
  copyFileSync(join(templates, "checks.json"), join(root, ".housekeeper", "checks.json"));
  assert.ok(loadChecks(root).length > 0);
});

test("agents-section.md is <= 60 lines and has both markers", () => {
  const text = read("agents-section.md");
  assert.ok(text.replace(/\n$/, "").split("\n").length <= 60);
  assert.ok(text.includes("<!-- housekeeper:start -->"));
  assert.ok(text.includes("<!-- housekeeper:end -->"));
});

test("pre-commit-hook.yaml is a local run-checks hook that ignores file names", () => {
  const text = read("pre-commit-hook.yaml");
  assert.match(text, /run-checks/);
  assert.match(text, /language: system/);
  assert.match(text, /pass_filenames: false/);
});

test("git-pre-commit.sh is a POSIX sh script that runs run-checks", () => {
  const text = read("git-pre-commit.sh");
  assert.ok(text.startsWith("#!/bin/sh\n"));
  assert.match(text, /run-checks/);
});

test("no CI pipeline template ships", () => {
  assert.equal(existsSync(join(templates, "github-workflow.yml")), false);
});
