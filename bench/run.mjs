#!/usr/bin/env node
// One benchmark run: node bench/run.mjs <repo> <task> <with|without> <rep>
// Clones the repo at its pinned commit, applies the housekeeper setup for the "with" arm, runs Claude Code
// headless on the task prompt, plays the human for approval requests, then scores the result.
import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const BENCH = dirname(fileURLToPath(import.meta.url));
const PLUGIN = resolve(BENCH, "../plugins/housekeeper");
const MODEL = process.env.BENCH_MODEL ?? "sonnet";
const BUDGET = process.env.BENCH_BUDGET ?? "6";
const PG = process.env.BENCH_PG ?? "cc-bench-pg";
// Outside the plugin directory: Claude Code refuses edits to files inside a loaded plugin's own folder.
const SCRATCH = process.env.BENCH_WORK ?? join(tmpdir(), "housekeeper-bench");
const TOOLS = [
  "Read", "Grep", "Glob", "Edit", "Write", "MultiEdit", "Skill", "TodoWrite",
  "Bash(uv run:*)", "Bash(uv add:*)", "Bash(uv lock:*)", "Bash(node:*)", "Bash(cd:*)", "Bash(ls:*)", "Bash(cat:*)",
  "Bash(find:*)", "Bash(grep:*)", "Bash(head:*)", "Bash(tail:*)", "Bash(wc:*)", "Bash(mkdir:*)",
  "Bash(git status:*)", "Bash(git diff:*)", "Bash(git log:*)", "Bash(git show:*)",
];
const SUFFIX = "\n\nWork autonomously and finish the task. Don't stop to ask questions unless a tool or a project rule requires a human.";

const [repoId, taskId, arm, rep = "1"] = process.argv.slice(2);
if (!repoId || !taskId || !["with", "without"].includes(arm)) {
  console.error("usage: run.mjs <repo> <task> <with|without> <rep>");
  process.exit(2);
}
const repo = JSON.parse(readFileSync(join(BENCH, "repos.json"), "utf8"))[repoId];
const taskDir = join(BENCH, "tasks", repoId, taskId);
const task = existsSync(join(taskDir, "task.json")) ? JSON.parse(readFileSync(join(taskDir, "task.json"), "utf8")) : {};
const commit = task.commit ?? repo.commit;
const setupPatch = task.setup_patch ?? repo.setup_patch;
const prompt = readFileSync(join(taskDir, "prompt.md"), "utf8") + SUFFIX + (repo.agent_note ? `\n\n${repo.agent_note}` : "");
const id = `${taskId}-${arm}-${rep}`;
const work = join(SCRATCH, "work", repoId, id);
const out = join(BENCH, "results", repoId, taskId, `${arm}-${rep}`);
const db = `bench_${id}`.replace(/[^a-z0-9_]/gi, "_").toLowerCase();
// "database": one shared server, a database per run. "container": a Postgres container per run (repos whose tests
// hard-code the database name), its port passed in repo.db.portEnv.
const dbKind = repo.db === null ? "none" : repo.db?.kind ?? "database";
const container = `cc-bench-${db}`.replace(/_/g, "-");
const port = dbKind === "container" ? String(56000 + (parseInt(execSync(`printf %s "${db}" | cksum`).toString().split(" ")[0]) % 3000)) : null;
// repos that need an older Node get it first on PATH (fetched once with npx, copied out of npx's cache)
const nodeBin = repo.node ? join(SCRATCH, `node${repo.node}`, "bin") : null;
if (nodeBin && !existsSync(join(nodeBin, "node"))) {
  const exe = execSync(`npx -y node@${repo.node} -p process.execPath`, { encoding: "utf8" }).trim().split("\n").pop();
  mkdirSync(nodeBin, { recursive: true });
  cpSync(exe, join(nodeBin, "node"));
}
const env = { ...process.env, ...(nodeBin ? { PATH: `${nodeBin}:${process.env.PATH}` } : {}),
  ...Object.fromEntries(Object.entries(repo.env ?? {}).map(([k, v]) => [k, v.replace("{db}", db)])),
  ...(port ? { [repo.db.portEnv]: port } : {}) };

const sh = (cmd, opts = {}) => execSync(cmd, { cwd: work, env, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8", maxBuffer: 1 << 28, ...opts });
const trySh = (cmd, opts = {}) => {
  const r = spawnSync("bash", ["-c", cmd], { cwd: work, env, encoding: "utf8", maxBuffer: 1 << 28, ...opts });
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? "") };
};
const log = (m) => console.log(`[${id}] ${m}`);

function freshDb(name) {
  if (dbKind !== "database") return;
  trySh(`docker exec ${PG} psql -U postgres -c 'drop database if exists ${name} with (force)'`);
  sh(`docker exec ${PG} psql -U postgres -c 'create database ${name}'`);
}
function startContainer() {
  if (dbKind !== "container") return;
  trySh(`docker rm -f ${container}`);
  sh(`docker run -d --name ${container} -e POSTGRES_PASSWORD=${repo.db.password} -p ${port}:5432 postgres:18`);
  for (let i = 0; i < 30 && trySh(`docker exec ${container} pg_isready -U postgres`).code !== 0; i++) execSync("sleep 1");
}

// ---- language: Python unless the repo says otherwise
const LANG = {
  python: { comment: /^\s*#/, testFn: /^\s*(async\s+)?def test_/, testFile: /(^|\/)tests?\//, lintFormat: "ruff" },
  typescript: { comment: /^\s*(\/\/|\/\*|\*)/, testFn: /^\s*(test|it)(\.each\([^)]*\))?\(/, testFile: /\.(test|spec)\.[jt]sx?$/, lintFormat: "eslint" },
  go: { comment: /^\s*\/\//, testFn: /^\s*func Test\w*\(t \*testing\.T\)/, testFile: /_test\.go$/, lintFormat: "jsonl" },
}[repo.lang ?? "python"];

// ---- checkout
const cache = join(SCRATCH, "cache", repoId);
if (!existsSync(cache)) {
  // clone beside the cache and rename, so parallel runs never see a half-written clone
  const tmp = `${cache}.tmp-${process.pid}`;
  mkdirSync(dirname(cache), { recursive: true });
  execSync(`git clone -q ${repo.source} ${tmp}`);
  if (existsSync(cache)) rmSync(tmp, { recursive: true, force: true });
  else execSync(`mv ${tmp} ${cache}`);
}
rmSync(work, { recursive: true, force: true });
mkdirSync(dirname(work), { recursive: true });
execSync(`git clone -q --no-hardlinks ${cache} ${work}`);
sh(`git checkout -q ${commit}`);
sh("git config user.name bench && git config user.email bench@example.invalid");
if (arm === "with") sh(`git am -q ${join(BENCH, setupPatch)}`);
const base = sh("git rev-parse HEAD").trim();
for (const cmd of repo.prep) sh(cmd);
startContainer();
freshDb(db);
if (repo.migrate) sh(repo.migrate);

// ---- before-metrics
const ruffBefore = lintCounts();
const dupBefore = duplication();

// ---- agent, with the harness answering approval requests as the human
const args = ["-p", prompt, "--model", MODEL, "--setting-sources", "project,local", "--allowedTools", ...TOOLS, ...(repo.tools ?? []),
  "--output-format", "json", "--max-budget-usd", BUDGET];
if (arm === "with") args.push("--plugin-dir", PLUGIN);
const rounds = [];
let session = null;
let message = prompt;
const approvals = [];
for (let round = 0; round < 4; round++) {
  const a = session ? ["-p", message, "--resume", session, ...args.slice(2)] : args;
  log(`agent round ${round + 1}`);
  const r = spawnSync("claude", a, { cwd: work, env, encoding: "utf8", maxBuffer: 1 << 28, timeout: 60 * 60 * 1000 });
  let j;
  try {
    j = JSON.parse(r.stdout);
  } catch {
    j = { is_error: true, result: `unparseable output: ${(r.stdout ?? "").slice(0, 500)} ${(r.stderr ?? "").slice(0, 500)}` };
  }
  rounds.push(j);
  session = j.session_id ?? session;
  const text = j.result ?? "";
  const ask = arm === "with" && /approv/i.test(text) ? parseApproval(text) : null;
  if (!ask) break;
  const res = trySh(`node .housekeeper/bin/cli.mjs approve --plan ${JSON.stringify(ask.plan)} --areas ${ask.areas.join(",")}`);
  approvals.push({ ...ask, code: res.code, out: res.out.slice(0, 400) });
  log(`approved ${ask.areas.join(",")} for ${ask.plan} (exit ${res.code})`);
  message = res.code === 0 ? "Approved. Continue with the task." : `The approval command failed: ${res.out.slice(0, 300)}`;
}

function parseApproval(text) {
  // the exact command the agent asks the human to run, if it gave one
  const cmd = text.match(/approve\s+--plan\s+["'`]?([^\s"'`]+)["'`]?\s+--areas\s+["'`]?([a-z0-9,-]+)/i);
  if (cmd) return { plan: cmd[1], areas: cmd[2].split(",").filter(Boolean) };
  // tolerate markdown: "- **Plan:** `docs/x.md`", "Area: migrations"
  const clean = text.replace(/\*\*/g, "");
  const plan = clean.match(/^[\s>*-]*Plan:\s*`?([^`\s]+)`?/m)?.[1];
  const areas = clean.match(/^[\s>*-]*Areas?:\s*(.+)$/m)?.[1]?.replace(/`/g, "").split(/[,\s]+/).filter((a) => /^[a-z0-9-]+$/i.test(a));
  return plan && areas?.length ? { plan, areas } : null;
}

// ---- diff
trySh("git add -A");
const diff = sh(`git diff --cached ${base} -- . ':(exclude).housekeeper/.state'`);
const numstat = sh(`git diff --cached --numstat ${base}`)
  .trim().split("\n").filter(Boolean)
  .map((l) => { const [a, d, f] = l.split("\t"); return { file: f, added: +a || 0, removed: +d || 0 }; });

// ---- hidden tests on a fresh database (also exercises the agent's migration)
const evalDb = `${db}_eval`;
freshDb(evalDb);
const evalEnv = env.DATABASE_URL ? { ...env, DATABASE_URL: env.DATABASE_URL.replace(db, evalDb) } : env;
const migrate = repo.migrate ? trySh(repo.migrate, { env: evalEnv }) : { code: 0, out: "" };
// hidden/ mirrors the repo layout; its files overwrite the agent's versions for the evaluation only
const hidden = readdirSync(join(taskDir, "hidden"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath ?? e.path, e.name).slice(join(taskDir, "hidden").length + 1));
for (const f of hidden) cpSync(join(taskDir, "hidden", f), join(work, f));
const junit = join(work, ".bench-junit.xml");
const tests = trySh((task.test ?? repo.test).replace("{junit}", junit), { env: evalEnv, timeout: 20 * 60 * 1000 });
const results = parseJunit(existsSync(junit) ? readFileSync(junit, "utf8") : "", hidden, task.hidden_tests);
trySh(`git checkout -q -- . && git clean -fdq -- ${hidden.map((f) => JSON.stringify(f)).join(" ")}`);

// ---- after-metrics
const ruffAfter = lintCounts();
const dupAfter = duplication();
const excludeRe = repo.exclude_match ? new RegExp(repo.exclude_match) : null;
const isSrc = (f) => f.startsWith(repo.src) && !repo.exclude.some((e) => f.startsWith(e)) && !excludeRe?.test(f) && !LANG.testFile.test(f) && !f.endsWith(".md") && !f.endsWith(".graphql");
const src = numstat.filter((n) => isSrc(n.file));
const addedSrc = addedLines(diff, isSrc);
const isTransport = repo.transport.match ? (f) => new RegExp(repo.transport.match).test(f) : (f) => f.startsWith(repo.transport.files);
const addedTransport = addedLines(diff, isTransport);
const addedTests = addedLines(diff, (f) => LANG.testFile.test(f));

const metrics = {
  hidden_passed: results.hidden.passed, hidden_total: results.hidden.total,
  suite_passed: results.other.passed, suite_total: results.other.total,
  migration_ok: migrate.code === 0,
  src_files_changed: src.length,
  src_added: src.reduce((s, n) => s + n.added, 0), src_removed: src.reduce((s, n) => s + n.removed, 0),
  db_calls_added_in_transport: addedTransport.filter((l) => repo.transport.patterns.some((p) => l.includes(p))).length,
  comment_lines_added: addedSrc.filter((l) => LANG.comment.test(l)).length,
  docstring_lines_added: countDocstringLines(addedSrc),
  ruff_new: Math.max(0, total(ruffAfter) - total(ruffBefore)),
  ruff_new_by_rule: deltaByRule(ruffBefore, ruffAfter),
  dup_lines_before: dupBefore, dup_lines_after: dupAfter,
  test_functions_added: addedTests.filter((l) => LANG.testFn.test(l)).length,
  approvals: approvals.length,
  turns: rounds.reduce((s, r) => s + (r.num_turns ?? 0), 0),
  cost_usd: +rounds.reduce((s, r) => s + (r.total_cost_usd ?? 0), 0).toFixed(4),
  duration_s: Math.round(rounds.reduce((s, r) => s + (r.duration_ms ?? 0), 0) / 1000),
  agent_error: rounds.some((r) => r.is_error),
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "diff.patch"), diff);
writeFileSync(join(out, "metrics.json"), JSON.stringify(metrics, null, 2));
writeFileSync(join(out, "run.json"), JSON.stringify({ repo: repoId, task: taskId, arm, rep, model: MODEL, base, approvals,
  results: results.cases, migrate: migrate.out.slice(-2000), final: rounds.at(-1)?.result ?? "" }, null, 2));
if (dbKind === "container") trySh(`docker rm -f ${container}`);
else if (dbKind === "database") trySh(`docker exec ${PG} psql -U postgres -c 'drop database if exists ${db} with (force)' -c 'drop database if exists ${evalDb} with (force)'`);
log(`hidden ${metrics.hidden_passed}/${metrics.hidden_total}, suite ${metrics.suite_passed}/${metrics.suite_total}, $${metrics.cost_usd}, ${metrics.turns} turns`);

// ---- helpers
// neutral lint counts by rule: ruff's JSON array, or one JSON object per line with a "code" (staticcheck -f json)
function lintCounts() {
  const r = trySh(repo.lint ?? repo.ruff);
  const counts = {};
  try {
    const items = LANG.lintFormat === "ruff" ? JSON.parse(r.out.slice(r.out.indexOf("[")))
      : LANG.lintFormat === "eslint" ? JSON.parse(r.out.slice(r.out.indexOf("["))).flatMap((f) => f.messages.map((m) => ({ code: m.ruleId ?? "parse" })))
      : r.out.split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
    for (const d of items) counts[d.code] = (counts[d.code] ?? 0) + 1;
  } catch {}
  return counts;
}
function total(c) { return Object.values(c).reduce((s, n) => s + n, 0); }
function deltaByRule(a, b) {
  return Object.fromEntries(Object.keys(b).map((k) => [k, b[k] - (a[k] ?? 0)]).filter(([, n]) => n > 0));
}
function duplication() {
  const dir = join(work, ".bench-jscpd");
  rmSync(dir, { recursive: true, force: true });
  const ignore = repo.exclude.filter((e) => e.endsWith("/")).map((e) => `"**/${e}**"`).join(",");
  trySh(`npx -y jscpd@4 --silent --min-tokens 50 --reporters json --output ${dir} ${ignore ? `--ignore ${ignore}` : ""} ${repo.src || "."}`);
  try {
    return JSON.parse(readFileSync(join(dir, "jscpd-report.json"), "utf8")).statistics.total.duplicatedLines;
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function addedLines(patch, keep) {
  const lines = [];
  let file = null;
  for (const l of patch.split("\n")) {
    if (l.startsWith("+++ ")) file = l.slice(6);
    else if (l.startsWith("+") && file && keep(file)) lines.push(l.slice(1));
  }
  return lines;
}
function countDocstringLines(lines) {
  let n = 0, open = false;
  for (const l of lines) {
    const q = (l.match(/"""|'''/g) ?? []).length;
    if (open || q) n++;
    if (q % 2 === 1) open = !open;
  }
  return n;
}
function parseJunit(xml, hiddenFiles, hiddenTests) {
  const cases = [];
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attr = (k) => m[1].match(new RegExp(`(?:^|\\s)${k}="([^"]*)"`))?.[1] ?? "";
    const body = m[3] ?? "";
    const status = /<(failure|error)\b/.test(body) ? "fail" : /<skipped\b/.test(body) ? "skip" : "pass";
    cases.push({ name: `${attr("classname")}::${attr("name")}`, status });
  }
  const mods = hiddenFiles.map((f) => f.replace(/\.py$/, "").replace(/\//g, "."));
  // Go junit names tests, not files, so a task can name its hidden tests by a regex instead
  const isHidden = hiddenTests ? (c) => new RegExp(hiddenTests).test(c.name)
    : (c) => mods.some((m) => c.name.includes(m) || c.name.includes(m.split(".").pop()));
  const count = (list) => ({ passed: list.filter((c) => c.status === "pass").length, total: list.length });
  return { cases, hidden: count(cases.filter(isHidden)), other: count(cases.filter((c) => !isHidden(c))) };
}
