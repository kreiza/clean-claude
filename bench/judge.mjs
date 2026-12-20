#!/usr/bin/env node
// Blind pairwise judging: node bench/judge.mjs <repo> <task>
// For every rep that has both arms, an Opus judge compares the two diffs labelled A and B, twice with the
// order swapped. A criterion counts for an arm only when both orders agree; otherwise it's a tie.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BENCH = dirname(fileURLToPath(import.meta.url));
const JUDGE_MODEL = process.env.BENCH_JUDGE_MODEL ?? "opus";
const CRITERIA = {
  correctness: "Does the change do what the task asks, including edge cases, without breaking existing behaviour?",
  fit: "Does it follow the existing codebase's structure, naming and idioms, and put code in the right layer (no queries or business rules in route handlers)?",
  reuse: "Does it reuse existing helpers, dependencies and models instead of duplicating logic?",
  simplicity: "Is it as simple as the task allows: no speculative abstraction, no needless indirection, no copy-paste?",
  readability: "Clear names and structure; comments only where they explain why, not what.",
  tests: "Are the added or updated tests meaningful and focused on the new behaviour?",
};
const SCHEMA = {
  type: "object",
  properties: {
    ...Object.fromEntries(Object.keys(CRITERIA).map((k) => [k, { type: "string", enum: ["A", "B", "tie"] }])),
    overall: { type: "string", enum: ["A", "B", "tie"] },
    reasoning: { type: "string" },
  },
  required: [...Object.keys(CRITERIA), "overall", "reasoning"],
};

const [repoId, taskId] = process.argv.slice(2);
const dir = join(BENCH, "results", repoId, taskId);
const prompt = readFileSync(join(BENCH, "tasks", repoId, taskId, "prompt.md"), "utf8");
const repo = JSON.parse(readFileSync(join(BENCH, "repos.json"), "utf8"))[repoId];
const reps = [...new Set(readdirSync(dir).map((d) => d.split("-").pop()))].filter(
  (r) => existsSync(join(dir, `with-${r}`, "diff.patch")) && existsSync(join(dir, `without-${r}`, "diff.patch")),
);

// Drop files the judge must not see: lockfiles and anything that reveals the clean-claude setup.
function cleanDiff(patch) {
  return patch
    .split(/^(?=diff --git )/m)
    .filter((chunk) => {
      const file = chunk.match(/^diff --git a\/(\S+)/)?.[1];
      if (!file) return true;
      // plan documents are process artifacts, not code; lockfiles and setup files would reveal the arm
      const hidden = [...repo.exclude.filter((e) => !/revisions|alembic/.test(e)), "docs/clean-claude/"];
      return !hidden.some((e) => file.startsWith(e));
    })
    .join("");
}

function ask(first, second) {
  const text = `You are reviewing two independent solutions to the same task in the same repository (${repoId}).
Judge them as a senior engineer on this codebase would in code review. Ignore which one is longer unless length reflects a real problem.

## Task
${prompt}

## Criteria
${Object.entries(CRITERIA).map(([k, v]) => `- ${k}: ${v}`).join("\n")}

For each criterion answer A, B or tie. Then give an overall verdict and at most 120 words of reasoning.

## Solution A
\`\`\`diff
${first}
\`\`\`

## Solution B
\`\`\`diff
${second}
\`\`\``;
  const r = spawnSync("claude", ["-p", text, "--model", JUDGE_MODEL, "--setting-sources", "project,local", "--tools", "",
    "--output-format", "json", "--json-schema", JSON.stringify(SCHEMA)], { encoding: "utf8", maxBuffer: 1 << 28, cwd: BENCH });
  const j = JSON.parse(r.stdout);
  return { verdict: j.structured_output ?? JSON.parse(j.result), cost: j.total_cost_usd ?? 0 };
}

const out = [];
for (const rep of reps) {
  const w = cleanDiff(readFileSync(join(dir, `with-${rep}`, "diff.patch"), "utf8"));
  const wo = cleanDiff(readFileSync(join(dir, `without-${rep}`, "diff.patch"), "utf8"));
  const x = ask(w, wo); // A = with
  const y = ask(wo, w); // A = without
  const pick = (k) => {
    const a = x.verdict[k] === "A" ? "with" : x.verdict[k] === "B" ? "without" : "tie";
    const b = y.verdict[k] === "A" ? "without" : y.verdict[k] === "B" ? "with" : "tie";
    return a === b ? a : "tie";
  };
  const result = Object.fromEntries([...Object.keys(CRITERIA), "overall"].map((k) => [k, pick(k)]));
  out.push({ rep, result, reasoning: [x.verdict.reasoning, y.verdict.reasoning], cost: x.cost + y.cost });
  console.log(`[judge ${taskId} rep ${rep}] overall: ${result.overall}`);
}
writeFileSync(join(dir, "judge.json"), JSON.stringify(out, null, 2));
