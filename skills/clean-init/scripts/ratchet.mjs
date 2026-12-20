import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { toPosix } from "./glob.mjs";

const LINE = /^([^\s:][^:]*):(\d+)(?::\d+)?:\s*([A-Za-z][\w./-]*)/;

export function parseViolations(output) {
  const counts = {};
  for (const line of output.split(/\r?\n/)) {
    const m = LINE.exec(line);
    if (!m) continue;
    const key = `${toPosix(m[1])}|${m[3]}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export const FORMATS = ["lines", "sarif", "eslint-json"];

/** file:// URI or path -> posix path, relative to cwd when it lies under it. */
function relPath(raw, cwd) {
  let p = String(raw);
  if (p.startsWith("file://")) {
    p = p.slice("file://".length);
    if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1);
  }
  try {
    p = decodeURIComponent(p);
  } catch {
    // keep as-is
  }
  p = toPosix(p);
  // tools report real paths, so also try cwd with symlinks resolved (e.g. macOS /var -> /private/var)
  let real = cwd;
  try {
    real = realpathSync(cwd);
  } catch {
    // cwd may not exist
  }
  for (const c of [cwd, real]) {
    const base = toPosix(c).replace(/\/+$/, "");
    if (base && p.startsWith(`${base}/`)) return p.slice(base.length + 1);
  }
  return p;
}

const bump = (counts, key) => {
  counts[key] = (counts[key] ?? 0) + 1;
};

export function parseSarif(text, cwd) {
  const doc = JSON.parse(text);
  const counts = {};
  for (const run of doc.runs ?? []) {
    for (const r of run.results ?? []) {
      if (Array.isArray(r.suppressions) && r.suppressions.length) continue;
      const rule = r.ruleId ?? r.rule?.id ?? "unknown";
      const uri = r.locations?.[0]?.physicalLocation?.artifactLocation?.uri;
      bump(counts, `${uri === undefined ? "(no file)" : relPath(uri, cwd)}|${rule}`);
    }
  }
  return counts;
}

export function parseEslintJson(text, cwd) {
  const doc = JSON.parse(text);
  if (!Array.isArray(doc)) throw new Error("expected a JSON array of file results");
  const counts = {};
  for (const f of doc) {
    for (const m of f.messages ?? []) {
      const rule = m.ruleId ?? (m.fatal ? "eslint-fatal" : "eslint");
      bump(counts, `${relPath(f.filePath, cwd)}|${rule}`);
    }
  }
  return counts;
}

const JSON_PARSERS = { sarif: parseSarif, "eslint-json": parseEslintJson };

export function compareCounts(baseline, current) {
  const added = [];
  const improved = [];
  for (const key of new Set([...Object.keys(baseline), ...Object.keys(current)])) {
    const b = baseline[key] ?? 0;
    const c = current[key] ?? 0;
    if (c > b) added.push({ key, baseline: b, current: c });
    else if (c < b) improved.push({ key, baseline: b, current: c });
  }
  return { added, improved };
}

/** Runs argv without a shell. Resolves {spawnError} or {status, signal, output (stdout+stderr), stdout}; never rejects. */
export function runCommand(cmd, cwd) {
  return new Promise((resolve) => {
    let output = "";
    let stdout = "";
    let child;
    try {
      child = spawn(cmd[0], cmd.slice(1), { cwd, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return resolve({ spawnError: e });
    }
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      output += d;
      stdout += d;
    });
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ spawnError: e }));
    child.on("close", (status, signal) => resolve({ status, signal, output, stdout }));
  });
}

function readBaseline(baselinePath) {
  let data;
  try {
    data = JSON.parse(readFileSync(baselinePath, "utf8"));
  } catch (e) {
    throw new Error(`cannot read baseline ${baselinePath}: ${e.message}`);
  }
  if (!data || typeof data.counts !== "object" || data.counts === null || Array.isArray(data.counts)) {
    throw new Error(`invalid baseline ${baselinePath}: missing "counts" object`);
  }
  return data.counts;
}

const fmt = (list) => list.map((a) => `  ${a.key}: ${a.baseline} -> ${a.current}`).join("\n");

export async function runRatchet({ baselinePath, cmd, update = false, cwd = process.cwd(), format = "lines", report }) {
  if (!Array.isArray(cmd) || cmd.length === 0) return { code: 2, report: "ratchet: empty command" };
  if (!FORMATS.includes(format)) return { code: 2, report: `ratchet: unknown format "${format}" (use ${FORMATS.join(", ")})` };
  const reportPath = report && format !== "lines" ? resolve(cwd, report) : undefined;
  if (reportPath) {
    rmSync(reportPath, { force: true });
    mkdirSync(dirname(reportPath), { recursive: true });
  }
  const run = await runCommand(cmd, cwd);
  if (run.spawnError) return { code: 2, report: `ratchet: cannot run ${cmd[0]}: ${run.spawnError.message}` };
  let current;
  if (format === "lines") {
    current = parseViolations(run.output);
  } else {
    let text = run.stdout;
    if (reportPath) {
      if (!existsSync(reportPath)) {
        return { code: 2, report: `ratchet: no report written at ${report} (exit ${run.status ?? run.signal})\n${run.output.trim()}` };
      }
      text = readFileSync(reportPath, "utf8");
    }
    try {
      current = JSON_PARSERS[format](text, cwd);
    } catch (e) {
      return { code: 2, report: `ratchet: cannot parse ${format} output: ${e.message}\n${run.output.trim()}` };
    }
  }
  if (format === "lines" && run.status !== 0 && Object.keys(current).length === 0) {
    const how = run.status === null ? `killed by ${run.signal}` : `exit ${run.status}`;
    return {
      code: 2,
      report: `ratchet: tool failed and produced no parseable violations (${how})\n${run.output.trim()}`,
    };
  }

  if (update) {
    let warning = "";
    if (existsSync(baselinePath)) {
      try {
        const { added } = compareCounts(readBaseline(baselinePath), current);
        if (added.length) warning = `\nWARNING: baseline increased:\n${fmt(added)}`;
      } catch {
        // unreadable old baseline is being replaced
      }
    }
    mkdirSync(dirname(baselinePath), { recursive: true });
    writeFileSync(baselinePath, JSON.stringify({ cmd, format, counts: current }, null, 2) + "\n");
    return { code: 0, report: `baseline written: ${baselinePath} (${Object.keys(current).length} keys)${warning}` };
  }

  if (!existsSync(baselinePath)) {
    return { code: 2, report: `ratchet: no baseline at ${baselinePath}; run with --update to create it` };
  }
  let baseline;
  try {
    baseline = readBaseline(baselinePath);
  } catch (e) {
    return { code: 2, report: `ratchet: ${e.message}` };
  }
  const { added, improved } = compareCounts(baseline, current);
  if (added.length) return { code: 1, report: `new violations:\n${fmt(added)}` };
  if (improved.length) {
    return { code: 0, report: `no new violations; improved:\n${fmt(improved)}\nrun with --update to lock in improvements` };
  }
  return { code: 0, report: "no new violations" };
}
