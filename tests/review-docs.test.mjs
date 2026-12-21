import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findReviewDocs } from "../plugins/housekeeper/skills/clean-init/scripts/reviewdocs.mjs";

const cli = join(dirname(fileURLToPath(import.meta.url)), "../plugins/housekeeper/skills/clean-init/scripts/cli.mjs");

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "cc-review-docs-"));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), body);
  }
  return root;
}

const billingRepo = () =>
  repo({
    "docs/billing.md": "# Billing\n\nMoney is Decimal.\n",
    "security.md": "# Security\n\nNo secrets in logs.\n",
    "docs/review-checklist.md": "# Checklist\n",
    "docs/architecture.md": "# Architecture\n\n## Review checklist\n\n- layers\n",
    "docs/setup.md": "# Setup\n\nRun uv sync.\n",
    "README.md": "# App\n\nSecurity matters.\n",
    "CHANGELOG.md": "# Billing changes\n",
    "docs/housekeeper/audits/2026-01-01-audit.md": "# Billing audit\n",
    "docs/superpowers/plans/billing.md": "# Billing plan\n",
    "node_modules/x/security.md": "# Security\n",
    "app/billing/service.py": "x = 1\n",
  });

test("finds review docs by name and by a review/checklist heading", () => {
  const found = findReviewDocs(billingRepo());
  assert.deepEqual(
    found.map((d) => d.path),
    ["docs/architecture.md", "docs/billing.md", "docs/review-checklist.md", "security.md"],
  );
  const byPath = Object.fromEntries(found.map((d) => [d.path, d]));
  assert.equal(byPath["docs/billing.md"].area, "billing");
  assert.equal(byPath["security.md"].area, "security");
  assert.equal(byPath["docs/architecture.md"].area, null);
  assert.match(byPath["docs/architecture.md"].reason, /heading/);
});

test("skips README, CHANGELOG, housekeeper and superpowers docs, and vendored dirs", () => {
  const paths = findReviewDocs(billingRepo()).map((d) => d.path);
  for (const p of ["README.md", "CHANGELOG.md", "docs/setup.md"]) assert.ok(!paths.includes(p), p);
  assert.ok(!paths.some((p) => p.startsWith("docs/housekeeper/") || p.startsWith("docs/superpowers/") || p.startsWith("node_modules/")));
});

test("matches names case-insensitively and with separators", () => {
  const paths = findReviewDocs(repo({ "SECURITY.md": "# s\n", "docs/PAYMENTS_GUIDE.md": "# p\n", ".github/data-privacy.md": "# p\n" })).map((d) => d.path);
  assert.deepEqual(paths, [".github/data-privacy.md", "SECURITY.md", "docs/PAYMENTS_GUIDE.md"]);
});

test("an empty repo has no review docs", () => {
  assert.deepEqual(findReviewDocs(repo({})), []);
});

test("cli review-docs prints the list as JSON", () => {
  const r = spawnSync(process.execPath, [cli, "review-docs", "--root", billingRepo()], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(JSON.parse(r.stdout).docs.some((d) => d.path === "docs/billing.md"));
});

test("how-to and release docs are not review guides", () => {
  const paths = findReviewDocs(
    repo({
      "deployment.md": "# Deployment\n\nYou must set DOMAIN.\n",
      "release-notes.md": "# Release notes\n",
      "docs/billing-api-reference.md": "# Billing API\n",
      "docs/auth_guidelines.md": "# Auth\n",
    }),
  ).map((d) => d.path);
  assert.deepEqual(paths, ["docs/auth_guidelines.md"]);
});
