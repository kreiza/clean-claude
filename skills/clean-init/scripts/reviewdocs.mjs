import { readFileSync } from "node:fs";
import { join, basename } from "node:path";
import { walkFiles } from "./glob.mjs";

// Words in a doc's file name that mark it as a review guide for an area. null: a generic review guide.
const NAME_AREAS = {
  billing: "billing", payment: "billing", payments: "billing", invoicing: "billing",
  security: "security",
  auth: "auth", authentication: "auth", authorization: "auth", permissions: "auth",
  privacy: "personal-data", gdpr: "personal-data", pii: "personal-data", hipaa: "personal-data",
  migrations: "migrations", migration: "migrations",
  deploy: "deploy",
  review: null, checklist: null, guidelines: null,
};
// Other words allowed in a review guide's file name ("payments_guide", "data-privacy"); any other word means
// the doc is about something else ("billing-api-reference", "release-notes").
const GUIDE_WORDS = new Set(["guide", "guidelines", "rules", "policy", "policies", "standards", "review", "checklist", "data", "docs"]);

const SKIP_NAMES = ["readme", "changelog", "license", "code_of_conduct", "agents", "claude", "gemini"];
const SKIP_PREFIXES = ["docs/clean-claude/", "docs/superpowers/", ".clean-claude/"];
const REVIEW_HEADING = /^#{1,6}\s.*\b(review|checklist)\b/im;

// Markdown files (depth ≤ 3) that read like project review guides: [{path, area, reason}], sorted by path.
export function findReviewDocs(root) {
  const out = [];
  for (const path of walkFiles(root, { maxDepth: 3 })) {
    if (!/\.md$/i.test(path) || SKIP_PREFIXES.some((p) => path.startsWith(p))) continue;
    const stem = basename(path).replace(/\.md$/i, "").toLowerCase();
    if (SKIP_NAMES.includes(stem)) continue;
    const words = stem.split(/[^a-z0-9]+/).filter(Boolean);
    const word = words.find((w) => w in NAME_AREAS);
    if (word !== undefined && words.every((w) => w in NAME_AREAS || GUIDE_WORDS.has(w))) {
      out.push({ path, area: NAME_AREAS[word], reason: `file name: ${word}` });
    } else if (REVIEW_HEADING.test(readFileSync(join(root, path), "utf8"))) {
      out.push({ path, area: null, reason: "has a review or checklist heading" });
    }
  }
  return out;
}
