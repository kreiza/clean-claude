import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { runRatchet, runCommand, FORMATS, isValidReportPath } from "./ratchet.mjs";

export function loadChecks(root) {
  const file = join(root, ".clean-claude", "checks.json");
  if (!existsSync(file)) return [];
  let data;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(`${file}: invalid JSON: ${e.message}`);
  }
  if (!data || !Array.isArray(data.checks)) throw new Error(`${file}: "checks" must be an array`);
  const names = new Map();
  const baselines = new Map();
  data.checks.forEach((c, i) => {
    if (!c || typeof c.name !== "string" || !c.name) throw new Error(`${file}: checks[${i}] needs a string "name"`);
    if (!Array.isArray(c.cmd) || c.cmd.length === 0 || !c.cmd.every((s) => typeof s === "string")) {
      throw new Error(`${file}: checks[${i}] ("${c.name}") needs "cmd" as a non-empty array of strings`);
    }
    if (c.baseline !== undefined && typeof c.baseline !== "string") {
      throw new Error(`${file}: checks[${i}] ("${c.name}") "baseline" must be a string`);
    }
    if (c.format !== undefined && !FORMATS.includes(c.format)) {
      throw new Error(`${file}: checks[${i}] ("${c.name}") "format" must be one of ${FORMATS.join(", ")}`);
    }
    if (c.report !== undefined && (c.format ?? "lines") === "lines") {
      throw new Error(`${file}: checks[${i}] ("${c.name}") "report" needs "format" sarif or eslint-json`);
    }
    if (c.report !== undefined && !isValidReportPath(c.report, root)) {
      throw new Error(`${file}: checks[${i}] ("${c.name}") "report" must be a relative path under .clean-claude/.tmp/ without ".."`);
    }
    // one entry per tool per project root: a repeated name or baseline means two packs' entries were not merged
    if (names.has(c.name)) throw new Error(`${file}: checks[${i}] duplicate name "${c.name}" (also checks[${names.get(c.name)}])`);
    names.set(c.name, i);
    if (c.baseline !== undefined) {
      const b = resolve(root, c.baseline);
      if (baselines.has(b)) throw new Error(`${file}: checks[${i}] ("${c.name}") duplicate baseline "${c.baseline}" (also checks[${baselines.get(b)}])`);
      baselines.set(b, i);
    }
  });
  return data.checks;
}

/** The checks.json entry whose baseline resolves to `baselinePath`, or undefined. */
export function checkForBaseline(root, baselinePath) {
  const target = resolve(baselinePath);
  return loadChecks(root).find((c) => c.baseline !== undefined && resolve(root, c.baseline) === target);
}

const LABEL = ["PASS", "FAIL", "ERROR"];

export async function runChecks(root) {
  const file = join(root, ".clean-claude", "checks.json");
  if (!existsSync(file)) return { code: 2, report: `no checks configured (${file})` };
  const checks = loadChecks(root);
  if (checks.length === 0) return { code: 0, report: "0 checks configured" };
  const lines = [];
  let code = 0;
  for (const check of checks) {
    let result;
    if (check.baseline) {
      result = await runRatchet({ baselinePath: resolve(root, check.baseline), cmd: check.cmd, cwd: root, format: check.format, report: check.report });
    } else {
      const run = await runCommand(check.cmd, root);
      if (run.spawnError) result = { code: 2, report: `cannot run ${check.cmd[0]}: ${run.spawnError.message}` };
      else if (run.status === 0) result = { code: 0, report: "" };
      else result = { code: 1, report: run.output.trim() };
    }
    code = Math.max(code, result.code);
    lines.push(`${LABEL[result.code]} ${check.name}`);
    if (result.code !== 0 && result.report) lines.push(...result.report.split("\n").map((l) => `    ${l}`));
  }
  return { code, report: lines.join("\n") };
}
