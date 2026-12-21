import { readFileSync, readdirSync, existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { dirname, resolve, join } from "node:path";
import { toPosix } from "./glob.mjs";
import { findProjectRoot, loadSafeguards, matchSensitive, relativePaths, briefPaths, SafeguardsError } from "./safeguards.mjs";
import { readApproval, clearApproval, isCovered, STATE_DIR } from "./approval.mjs";

const FILE_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const STATE_REASON = 'Approval state can only be written by the human-approved "approve" command.';
const WRITE_TOKENS = [">", "tee ", "sed -i", "mv ", "cp ", "rm ", "truncate "];

const PROTECTED_REASON =
  "This is a housekeeper protection/config file (safeguards, checks, bin, packs or baselines). The human must review this change.";
const RATCHET_REASON =
  "housekeeper baseline update: ratchet --update rewrites a baseline and can absorb new violations. The human must approve baseline changes.";
const REMOVE_CONFIG_REASON =
  "Deleting or moving housekeeper config (.housekeeper/) disables safeguards for this repository. The human must approve this.";
const SETTINGS_REASON =
  "This changes Claude Code hook and permission settings (.claude/settings*.json), which can disable housekeeper safeguards. The human must review this change.";
const BRIEF_REASON =
  "This is a project review doc used as a housekeeper safeguard brief. Changing it changes what the review checks. The human must review this change.";
const NO_VERIFY_REASON = "Skipping housekeeper's pre-commit checks needs human approval.";
const PROTECTED_BASH_HINTS = [".housekeeper/bin", "safeguards.json", "checks.json", ".housekeeper/packs", ".housekeeper/baselines"];
const STATE_BASH_HINTS = [".housekeeper/.state", ".state/", "approval.json", "writeapproval"];
// Only these exact, side-effect-free forms skip the approval prompt.
const SAFE_APPROVE_RE = /^node\s+[^\s;&|"'`$<>()\\#]*cli\.mjs\s+approve\s+--(?:status|clear)(?:\s+--root\s+[^\s;&|"'`$<>()\\#]+)?$/;

const isProtected = (relRaw) => {
  const rel = relRaw.toLowerCase();
  return rel === ".housekeeper/safeguards.json" ||
  rel === ".housekeeper/checks.json" ||
  [".housekeeper/bin/", ".housekeeper/packs/", ".housekeeper/baselines/"].some((p) => rel.startsWith(p));
};

// Plan and spec docs are never in a sensitive area: the safeguard flow itself writes them.
const EXEMPT_DOC_DIRS = ["docs/housekeeper/", "docs/superpowers/"];
const isExemptDoc = (root, file) => {
  const rels = relativePaths(root, file);
  return rels.length > 0 && rels.every((r) => EXEMPT_DOC_DIRS.some((d) => r.toLowerCase().startsWith(d)));
};

const PROJECT_SETTINGS = new Set([".claude/settings.json", ".claude/settings.local.json"]);
function isClaudeSettings(root, abs) {
  if (relativePaths(root, abs).some((r) => PROJECT_SETTINGS.has(r.toLowerCase()))) return true;
  const userDir = `${toPosix(resolve(homedir(), ".claude")).toLowerCase()}/`;
  const target = toPosix(abs).toLowerCase();
  return target.startsWith(userDir) && /^settings[^/]*\.json$/.test(target.slice(userDir.length));
}

const context = (additionalContext) => ({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext } });
const decide = (permissionDecision, permissionDecisionReason) => ({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason },
});

const PLUGIN_SCRIPTS = dirname(fileURLToPath(import.meta.url));

// Scripts in the repo's vendored .housekeeper/bin/ that differ from, or are missing next to, the running plugin's.
function outdatedScripts(root, scriptsDir) {
  const bin = join(root, ".housekeeper", "bin");
  if (!existsSync(bin) || resolve(scriptsDir) === resolve(bin)) return [];
  return readdirSync(scriptsDir)
    .filter((f) => f.endsWith(".mjs"))
    .sort()
    .filter((f) => !existsSync(join(bin, f)) || !readFileSync(join(bin, f)).equals(readFileSync(join(scriptsDir, f))));
}

export function sessionStart({ cwd, source, scriptsDir = PLUGIN_SCRIPTS } = {}) {
  const root = findProjectRoot(cwd ?? process.cwd());
  if (!root) {
    return context(
      "housekeeper is installed. If the user starts substantial work in a repository without .housekeeper/, offer to run the clean-init skill once.",
    );
  }
  // Approvals end with the session; resume, clear and compact continue it.
  if (source === "startup") clearApproval(root);
  const outdated = outdatedScripts(root, scriptsDir);
  const update = outdated.length
    ? ` This repo's .housekeeper/bin/ scripts differ from the installed housekeeper plugin (${outdated.join(", ")}). Tell the user once and offer to re-run the clean-init skill to review the update.`
    : "";
  return context(
    `This repository uses housekeeper. Before planning or writing code, load the using-housekeeper skill and follow .housekeeper/profile.md.${update}`,
  );
}

const areaReason = (file, ids) =>
  `"${file}" is in sensitive area(s) ${ids.join(", ")}, which this plan has not approved. Load the clean-safeguard skill: run its AI review, then ask the human to approve the plan scope.`;

const insideState = (root, file) =>
  relativePaths(root, file).some((r) => {
    const l = r.toLowerCase();
    return l === STATE_DIR || l.startsWith(`${STATE_DIR}/`);
  });

function loadOrError(root) {
  try {
    return { safeguards: loadSafeguards(root) };
  } catch (e) {
    if (e instanceof SafeguardsError) return { error: e.message };
    throw e;
  }
}

function fileToolDecision(root, input, file, now) {
  if (insideState(root, file)) return decide("deny", STATE_REASON);
  if (isClaudeSettings(root, file)) return decide("ask", SETTINGS_REASON);
  const protectedTarget = relativePaths(root, file).some(isProtected);
  const { safeguards, error } = loadOrError(root);
  if (protectedTarget) return decide("ask", PROTECTED_REASON);
  if (error) {
    return decide("deny", `housekeeper safeguards.json is invalid (${error}). Fix it before editing other files.`);
  }
  const briefs = briefPaths(safeguards).map((b) => b.toLowerCase());
  if (relativePaths(root, file).some((r) => briefs.includes(r.toLowerCase()))) return decide("ask", BRIEF_REASON);
  if (isExemptDoc(root, file)) return null;
  const ids = matchSensitive(root, file, safeguards);
  return isCovered(readApproval(root), ids, now) ? null : decide("deny", areaReason(file, ids));
}

const unquote = (v) => v.replace(/^(["'])(.*)\1$/, "$2");
const flagValue = (cmd, flag) => {
  const m = cmd.match(new RegExp(`--${flag}(?:=|\\s+)("[^"]*"|'[^']*'|\\S+)`));
  return m ? unquote(m[1]) : "(not given)";
};

// Static glob prefix before the first wildcard, trailing "/" trimmed; only if >= 2 segments.
function staticPrefix(glob) {
  const cut = glob.search(/[*?]/);
  const prefix = (cut === -1 ? glob : glob.slice(0, cut)).replace(/\/+$/, "");
  return prefix.split("/").filter(Boolean).length >= 2 ? prefix : null;
}

// Longest literal path segment (no wildcard, >= 4 chars), e.g. "billing" from "**/billing/**".
function literalSegment(glob) {
  return toPosix(glob)
    .split("/")
    .filter((seg) => seg.length >= 4 && !/[*?]/.test(seg))
    .reduce((best, seg) => (seg.length > best.length ? seg : best), "") || null;
}

const escapeRe = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TOKEN_START = "(^|[\\s=<>|;&(])";
// `<seg>/` at the start of a token, or `/<seg>/` anywhere.
const segmentInCommand = (norm, seg) => new RegExp(`(?:^|[\\s/=<>|;&(])${escapeRe(seg.toLowerCase())}/`).test(norm);

// An exact-file area entry: the full path, or its last two segments after a `cd` (e.g. "api/deps.py").
function fileInCommand(norm, file) {
  const segs = toPosix(file).toLowerCase().split("/").filter(Boolean);
  const tail = segs.slice(-2).join("/");
  const full = segs.join("/");
  const re = (v) => new RegExp(`(?:^|[\\s/=<>|;&(])${escapeRe(v)}(?=$|[\\s;&|<>)])`);
  return re(full).test(norm) || (segs.length > 2 && re(tail).test(norm)) ? file : null;
}

// Drops tokens that are paths under the exempt doc dirs, so they never match an area.
function stripExemptDocs(norm, root) {
  const rootRe = escapeRe(toPosix(root).toLowerCase());
  const dirs = EXEMPT_DOC_DIRS.map((d) => escapeRe(d)).join("|");
  // a token containing ".." is never exempt: it could traverse back into a sensitive area
  return norm.replace(new RegExp(`${TOKEN_START}(?![^\\s;&|<>()]*\\.\\.)(?:${rootRe}/|\\./)?(?:${dirs})[^\\s;&|<>()]*`, "g"), "$1");
}

// `git [global options] commit|push`, within one shell segment.
const GIT_COMMIT_RE = /\bgit\b[^;&|\n]*?\scommit\b/;
const GIT_COMMIT_OR_PUSH_RE = /\bgit\b[^;&|\n]*?\s(?:commit|push)\b/;
// `--no-verify` or a git-accepted abbreviation of it (`--no-veri`, `--no-verif`).
const NO_VERIFY_RE = /(?:^|\s)--no-veri(?:fy?)?(?=\s|$)/;
// commit's `-n`, alone or bundled (`-an`, `-nm`); a value-taking flag (m, f, c, t, u) ends the bundle.
const SHORT_N_RE = /(?:^|\s)-(?:(?![mfctu])[a-z])*n[a-z]*(?=\s|$)/;
const segments = (v) => v.split(/[;&|\n]/);

// Is this command skipping git hooks? `lower` is the lowercased command with quotes kept.
function skipsHooks(lower) {
  const norm = lower.replace(/['"\\]/g, "");
  if (segments(norm).some((seg) => GIT_COMMIT_OR_PUSH_RE.test(seg) && NO_VERIFY_RE.test(seg))) return true;
  // A quoted argument with whitespace that isn't a flag (a commit message) is text, not flags.
  const flags = lower.replace(/"(?!-)[^"]*\s[^"]*"|'(?!-)[^']*\s[^']*'/g, " ").replace(/['"\\]/g, "");
  return segments(flags).some((seg) => GIT_COMMIT_RE.test(seg) && SHORT_N_RE.test(seg));
}

// Redirects that write nothing: `2>&1`, `>/dev/null`, `2>>/dev/null`.
const HARMLESS_REDIRECT_RE = /\d*>&\d+|&?\d*>{1,2}\s*\/dev\/null\b/g;

function bashDecision(root, input, now) {
  const cmd = input.tool_input?.command;
  if (typeof cmd !== "string") return null;
  const trimmed = cmd.trim();
  const norm = cmd.toLowerCase().replace(/['"\\]/g, "").replace(HARMLESS_REDIRECT_RE, " ");
  // Collect every ask, run every deny check, then decide: any deny beats any ask.
  const asks = [];
  if (/cli\.mjs/.test(norm) && /\bapprove\b/.test(norm) && !SAFE_APPROVE_RE.test(trimmed)) {
    asks.push(
      `housekeeper approval: plan=${flagValue(cmd, "plan")} areas=${flagValue(cmd, "areas")}. Approve only if you reviewed the plan and its safeguard review.`,
    );
  }
  if ((norm.includes("rm ") || norm.includes("mv ")) && norm.includes(".housekeeper")) asks.push(REMOVE_CONFIG_REASON);
  if (/cli\.mjs/.test(norm) && /\bratchet\b/.test(norm) && /--update\b/.test(norm)) asks.push(RATCHET_REASON);
  if (skipsHooks(cmd.toLowerCase())) asks.push(NO_VERIFY_REASON);
  const deny = bashDenyReason(root, norm, now);
  if (deny) return decide("deny", deny);
  if (WRITE_TOKENS.some((t) => norm.includes(t))) {
    if (norm.includes(".claude/settings")) asks.push(SETTINGS_REASON);
    if (PROTECTED_BASH_HINTS.some((h) => norm.includes(h))) asks.push(PROTECTED_REASON);
    if (mentionsBrief(root, norm)) asks.push(BRIEF_REASON);
  }
  return asks.length ? decide("ask", asks[0]) : null;
}

// Does the command name a review-doc brief, by its path or (after a cd) its file name?
function mentionsBrief(root, norm) {
  const { safeguards } = loadOrError(root);
  if (!safeguards) return false;
  return briefPaths(safeguards).some((b) => {
    const name = b.toLowerCase().split("/").pop();
    return new RegExp(`(?:^|[\\s/=<>|;&(])${escapeRe(name)}(?=$|[\\s;&|<>)])`).test(norm);
  });
}

// The deny reason for a Bash command (state dir, or a write into an unapproved area), or null.
function bashDenyReason(root, norm, now) {
  if (STATE_BASH_HINTS.some((h) => norm.includes(h))) return STATE_REASON;
  if (!WRITE_TOKENS.some((t) => norm.includes(t))) return null;
  const { safeguards } = loadOrError(root);
  if (!safeguards) return null;
  const approval = readApproval(root);
  const target = stripExemptDocs(norm, root);
  for (const area of safeguards.areas) {
    if (isCovered(approval, [area.id], now)) continue;
    const globs = area.paths.filter((g) => /[*?]/.test(g));
    const files = area.paths.filter((g) => !/[*?]/.test(g));
    const hit =
      files.map((f) => fileInCommand(target, f)).find(Boolean) ??
      globs.map(staticPrefix).find((p) => p && target.includes(p.toLowerCase())) ??
      globs.map(literalSegment).find((seg) => seg && segmentInCommand(target, seg));
    if (hit) return areaReason(hit, [area.id]);
  }
  return null;
}

export function preToolUse(input, { now = Date.now() } = {}) {
  const cwd = input.cwd ?? process.cwd();
  if (FILE_TOOLS.has(input.tool_name)) {
    const target = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
    if (typeof target !== "string" || !target) return null;
    const abs = resolve(cwd, toPosix(target));
    const root = findProjectRoot(dirname(abs)) ?? findProjectRoot(cwd);
    return root ? fileToolDecision(root, input, abs, now) : null;
  }
  const root = findProjectRoot(cwd);
  if (!root) return null;
  if (input.tool_name === "Bash") return bashDecision(root, input, now);
  return null;
}

export function main(argv, stdin) {
  try {
    const input = JSON.parse(stdin);
    const handlers = { "session-start": sessionStart, "pre-tool-use": preToolUse };
    const handler = handlers[argv[0]];
    if (!handler) throw new Error(`unknown event "${argv[0]}"`);
    const out = handler(input);
    if (out) process.stdout.write(JSON.stringify(out) + "\n");
  } catch (e) {
    process.stderr.write(`housekeeper hook error: ${e.message}\n`);
  }
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let stdin = "";
  try {
    stdin = readFileSync(0, "utf8");
  } catch {}
  process.exitCode = main(process.argv.slice(2), stdin);
}
