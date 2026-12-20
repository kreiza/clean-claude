import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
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

/** Runs argv without a shell. Resolves {spawnError} or {status, signal, output}; never rejects. */
export function runCommand(cmd, cwd) {
  return new Promise((resolve) => {
    let output = "";
    let child;
    try {
      child = spawn(cmd[0], cmd.slice(1), { cwd, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return resolve({ spawnError: e });
    }
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", (e) => resolve({ spawnError: e }));
    child.on("close", (status, signal) => resolve({ status, signal, output }));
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

export async function runRatchet({ baselinePath, cmd, update = false, cwd }) {
  if (!Array.isArray(cmd) || cmd.length === 0) return { code: 2, report: "ratchet: empty command" };
  const run = await runCommand(cmd, cwd);
  if (run.spawnError) return { code: 2, report: `ratchet: cannot run ${cmd[0]}: ${run.spawnError.message}` };
  const current = parseViolations(run.output);
  if (run.status !== 0 && Object.keys(current).length === 0) {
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
    writeFileSync(baselinePath, JSON.stringify({ cmd, counts: current }, null, 2) + "\n");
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
