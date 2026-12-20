#!/usr/bin/env node
import { realpathSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname, join } from "node:path";
import { loadPacks, validatePacks, detectPacks } from "./packs.mjs";
import { validateSkills } from "./skills-check.mjs";
import { findProjectRoot, loadSafeguards, matchSensitive } from "./safeguards.mjs";
import { runRatchet } from "./ratchet.mjs";
import { runFreshness } from "./freshness.mjs";
import { runChecks, checkForBaseline } from "./checks.mjs";
import { vendor } from "./vendor.mjs";
import { findReviewDocs } from "./reviewdocs.mjs";
import { readApproval, writeApproval, clearApproval, isExpired } from "./approval.mjs";

const here = dirname(fileURLToPath(import.meta.url));

function flag(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function projectRoot(args) {
  const given = flag(args, "--root");
  const root = given ? (existsSync(join(resolve(given), ".clean-claude")) ? resolve(given) : null) : findProjectRoot(process.cwd());
  if (!root) console.error("not a clean-claude project");
  return root;
}

// Each handler takes args and returns an exit code (or a promise of one). Later tasks add commands here.
export const commands = {
  "check-packs"(args) {
    const dir = args.find((a) => !a.startsWith("--"));
    if (!dir) {
      console.error("usage: check-packs <dir>");
      return 2;
    }
    if (!existsSync(resolve(dir))) {
      console.error(`no such directory: ${dir}`);
      return 2;
    }
    const packs = loadPacks(resolve(dir));
    const errors = validatePacks(packs);
    if (errors.length) {
      console.log(errors.join("\n"));
      return 1;
    }
    console.log(`ok: ${packs.length} packs`);
    return 0;
  },
  "check-skills"(args) {
    const dir = args.find((a) => !a.startsWith("--"));
    if (!dir) {
      console.error("usage: check-skills <dir>");
      return 2;
    }
    if (!existsSync(resolve(dir))) {
      console.error(`no such directory: ${dir}`);
      return 2;
    }
    const errors = validateSkills(resolve(dir));
    if (errors.length) {
      console.log(errors.join("\n"));
      return 1;
    }
    console.log("ok: skills valid");
    return 0;
  },
  async freshness(args) {
    const mi = args.indexOf("--max-age");
    const dir = args.find((a, i) => !a.startsWith("--") && !(mi >= 0 && i === mi + 1));
    const maxAge = mi >= 0 ? args[mi + 1] : "180";
    if (!dir || !/^\d+$/.test(maxAge ?? "")) {
      console.error("usage: freshness <packsDir> [--max-age <days>] [--json]");
      return 2;
    }
    try {
      const { code, report } = await runFreshness({ packsDir: resolve(dir), maxAgeDays: Number(maxAge), json: args.includes("--json") });
      console.log(report);
      return code;
    } catch (e) {
      // an uncaught throw would exit 1, which the workflow reads as "packs flagged"
      console.error(`freshness: ${e.message}`);
      return 2;
    }
  },
  detect(args) {
    const root = resolve(flag(args, "--root") ?? ".");
    const packsDir = resolve(flag(args, "--packs") ?? resolve(here, "../packs"));
    console.log(JSON.stringify({ packs: detectPacks(root, loadPacks(packsDir)) }, null, 2));
    return 0;
  },
  "review-docs"(args) {
    const root = resolve(flag(args, "--root") ?? ".");
    console.log(JSON.stringify({ docs: findReviewDocs(root) }, null, 2));
    return 0;
  },
  sensitive(args) {
    const root = projectRoot(args);
    if (!root) return 2;
    const ri = args.indexOf("--root");
    const paths = args.filter((a, i) => !(ri >= 0 && (i === ri || i === ri + 1)));
    const sg = loadSafeguards(root);
    console.log(JSON.stringify(Object.fromEntries(paths.map((p) => [p, matchSensitive(root, p, sg)])), null, 2));
    return 0;
  },
  approve(args) {
    const root = projectRoot(args);
    if (!root) return 2;
    if (args.includes("--clear")) {
      clearApproval(root);
      return 0;
    }
    if (args.includes("--status")) {
      const approval = readApproval(root);
      console.log(JSON.stringify({ approval, expired: approval ? isExpired(approval) : false }, null, 2));
      return 0;
    }
    const plan = flag(args, "--plan");
    const areas = (flag(args, "--areas") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!plan || areas.length === 0) {
      console.error("usage: approve --plan <file> --areas a,b [--root R] | --clear | --status");
      return 2;
    }
    if (existsSync(join(root, ".clean-claude", "safeguards.json"))) {
      let known = null;
      try {
        known = new Set(loadSafeguards(root).areas.map((a) => a.id));
      } catch {}
      const unknown = known ? areas.filter((a) => !known.has(a)) : [];
      if (unknown.length) {
        console.error(`unknown area id(s): ${unknown.join(", ")}`);
        return 2;
      }
    }
    console.log(JSON.stringify(writeApproval(root, { plan, areas }), null, 2));
    return 0;
  },
  async ratchet(args) {
    const sep = args.indexOf("--");
    const cmd = sep >= 0 ? args.slice(sep + 1) : [];
    const head = sep >= 0 ? args.slice(0, sep) : args;
    const baselinePath = flag(head, "--baseline");
    if (sep < 0 || cmd.length === 0 || !baselinePath) {
      console.error("usage: ratchet --baseline F [--format sarif|eslint-json|lines] [--report P] [--update] -- <cmd...>");
      return 2;
    }
    try {
      let format = flag(head, "--format");
      let report = flag(head, "--report");
      let cwd = process.cwd();
      // A baseline that belongs to a checks.json entry is recorded exactly as run-checks will compare it:
      // format, report and cwd come from the entry, and contradicting flags are refused.
      const root = findProjectRoot(cwd);
      const entry = root ? checkForBaseline(root, resolve(baselinePath)) : undefined;
      if (entry) {
        for (const [name, given, want] of [["--format", format, entry.format ?? "lines"], ["--report", report, entry.report]]) {
          const same = name === "--report" && given !== undefined && want !== undefined ? resolve(cwd, given) === resolve(root, want) : given === want;
          if (given !== undefined && !same) {
            console.error(`ratchet: ${name} ${given} contradicts checks.json entry "${entry.name}" (${name.slice(2)} ${want ?? "none"}); use the entry's values`);
            return 2;
          }
        }
        format = entry.format;
        report = entry.report;
        cwd = root;
      }
      const { code, report: out } = await runRatchet({
        baselinePath: resolve(baselinePath),
        cmd,
        update: head.includes("--update"),
        cwd,
        format: format ?? undefined,
        report: report ?? undefined,
      });
      console.log(out);
      return code;
    } catch (e) {
      console.error(`ratchet: ${e.message}`);
      return 2;
    }
  },
  vendor(args) {
    const root = resolve(flag(args, "--root") ?? ".");
    const packIds = (flag(args, "--packs") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const packsDir = resolve(flag(args, "--packs-dir") ?? resolve(here, "../packs"));
    try {
      console.log(JSON.stringify(vendor({ root, packsDir, packIds, scriptsDir: here }), null, 2));
      return 0;
    } catch (e) {
      console.error(`vendor: ${e.message}`);
      return 2;
    }
  },
  async "run-checks"(args) {
    const root = projectRoot(args);
    if (!root) return 2;
    try {
      const { code, report } = await runChecks(root);
      console.log(report);
      return code;
    } catch (e) {
      console.error(e.message);
      return 2;
    }
  },
};

export async function main(argv) {
  const handler = commands[argv[0]];
  if (!handler) {
    console.error(`usage: cli.mjs <${Object.keys(commands).join("|")}> [args]`);
    return 2;
  }
  return await handler(argv.slice(1));
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
