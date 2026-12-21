import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { sessionStart, preToolUse } from "../plugins/housekeeper/skills/clean-init/scripts/hook.mjs";
import { writeApproval, readApproval, APPROVAL_TTL_MS } from "../plugins/housekeeper/skills/clean-init/scripts/approval.mjs";

const hook = fileURLToPath(new URL("../plugins/housekeeper/skills/clean-init/scripts/hook.mjs", import.meta.url));
const CFG = { areas: [{ id: "billing", paths: ["app/billing/**", "app/**/payments*.py"], brief: ".housekeeper/packs/billing.md" }] };
let root;
const NOW = 1_700_000_000_000;

before(() => {
  root = mkdtempSync(join(tmpdir(), "cc-hook-"));
  mkdirSync(join(root, ".housekeeper"));
  mkdirSync(join(root, "app", "billing"), { recursive: true });
  writeFileSync(join(root, ".housekeeper", "safeguards.json"), JSON.stringify(CFG));
});
after(() => rmSync(root, { recursive: true, force: true }));

const reset = () => rmSync(join(root, ".housekeeper", ".state"), { recursive: true, force: true });
const edit = (file, extra = {}, opts) =>
  preToolUse({ cwd: root, tool_name: "Edit", tool_input: { file_path: file, ...extra } }, opts);
const bash = (command) => preToolUse({ cwd: root, tool_name: "Bash", tool_input: { command } }, { now: NOW });
const decision = (r) => r?.hookSpecificOutput.permissionDecision;
const reason = (r) => r.hookSpecificOutput.permissionDecisionReason;

test("sessionStart context depends on project root", () => {
  assert.match(sessionStart({ cwd: root }).hookSpecificOutput.additionalContext, /uses housekeeper/);
  const none = mkdtempSync(join(tmpdir(), "cc-hook-none-"));
  const out = sessionStart({ cwd: none }).hookSpecificOutput;
  assert.equal(out.hookEventName, "SessionStart");
  assert.match(out.additionalContext, /offer to run the clean-init skill/);
  rmSync(none, { recursive: true, force: true });
});

test("sensitive edit denied, allowed when approved, denied when expired", () => {
  reset();
  const r = edit("app/billing/x.py", {}, { now: NOW });
  assert.equal(decision(r), "deny");
  assert.match(reason(r), /billing/);
  assert.match(reason(r), /clean-safeguard/);
  writeApproval(root, { plan: "p.md", areas: ["billing"] }, NOW);
  assert.equal(edit("app/billing/x.py", {}, { now: NOW }), null);
  assert.equal(decision(edit("app/billing/x.py", {}, { now: NOW + APPROVAL_TTL_MS + 1 })), "deny");
  reset();
});

test("non-sensitive edit allowed; notebook_path and no root handled", () => {
  assert.equal(edit("app/users.py"), null);
  const r = preToolUse({ cwd: root, tool_name: "NotebookEdit", tool_input: { notebook_path: "app/billing/n.ipynb" } }, { now: NOW });
  assert.equal(decision(r), "deny");
  const none = mkdtempSync(join(tmpdir(), "cc-hook-none-"));
  assert.equal(preToolUse({ cwd: none, tool_name: "Edit", tool_input: { file_path: "app/billing/x.py" } }), null);
  rmSync(none, { recursive: true, force: true });
});

test("state dir is protected, including via symlinked paths", () => {
  assert.equal(decision(edit(".housekeeper/.state/approval.json")), "deny");
  assert.equal(decision(edit(join(root, ".housekeeper", ".state", "approval.json"))), "deny");
  const link = join(tmpdir(), `cc-hook-link-${process.pid}`);
  symlinkSync(root, link);
  try {
    assert.equal(decision(edit(join(link, ".housekeeper", ".state", "approval.json"))), "deny");
  } finally {
    rmSync(link, { force: true });
  }
});

test("invalid safeguards.json fails closed except for itself", () => {
  const f = join(root, ".housekeeper", "safeguards.json");
  writeFileSync(f, "{not json");
  try {
    const r = edit("app/users.py");
    assert.equal(decision(r), "deny");
    assert.match(reason(r), /invalid/);
    assert.equal(decision(edit(".housekeeper/safeguards.json")), "ask");
    assert.equal(decision(bash("echo x > .housekeeper/.state/approval.json")), "deny");
    assert.equal(decision(bash("node .housekeeper/bin/cli.mjs approve --plan p.md --areas billing")), "ask");
    assert.equal(bash("sed -i '' s/a/b/ app/billing/charge.py"), null);
  } finally {
    writeFileSync(f, JSON.stringify(CFG));
  }
});

test("Bash: approve asks with parsed values; --status/--clear allowed", () => {
  const r = bash("node .housekeeper/bin/cli.mjs approve --plan p.md --areas billing");
  assert.equal(decision(r), "ask");
  assert.match(reason(r), /p\.md/);
  const q = bash(`node .housekeeper/bin/cli.mjs approve --plan "docs/my plan.md" --areas 'billing,auth'`);
  assert.match(reason(q), /docs\/my plan\.md/);
  assert.match(reason(q), /billing,auth/);
  assert.doesNotMatch(reason(q), /["']/);
  assert.equal(bash("node .housekeeper/bin/cli.mjs approve --status"), null);
  assert.equal(bash("node .housekeeper/bin/cli.mjs approve --clear"), null);
});

test("Bash: state dir writes denied; sensitive writes denied; reads allowed", () => {
  reset();
  assert.equal(decision(bash("echo x > .housekeeper/.state/approval.json")), "deny");
  const r = bash("sed -i '' s/a/b/ app/billing/charge.py");
  assert.equal(decision(r), "deny");
  assert.match(reason(r), /billing/);
  assert.equal(bash("ls app/billing"), null);
  assert.equal(bash("echo hi > app/other.txt"), null);
  writeApproval(root, { plan: "p.md", areas: ["billing"] }, NOW);
  assert.equal(bash("sed -i '' s/a/b/ app/billing/charge.py"), null);
  reset();
});

function run(arg, stdin) {
  return spawnSync(process.execPath, [hook, arg], { input: stdin, encoding: "utf8" });
}

test("main: invalid JSON fails open with stderr; valid input prints JSON", () => {
  const bad = run("pre-tool-use", "{nope");
  assert.equal(bad.status, 0);
  assert.match(bad.stderr, /housekeeper hook error/);
  assert.equal(bad.stdout, "");
  const ok = run("session-start", JSON.stringify({ cwd: root }));
  assert.equal(ok.status, 0);
  assert.match(JSON.parse(ok.stdout).hookSpecificOutput.additionalContext, /uses housekeeper/);
  const deny = run("pre-tool-use", JSON.stringify({ cwd: root, tool_name: "Write", tool_input: { file_path: "app/billing/a.py" } }));
  assert.equal(JSON.parse(deny.stdout).hookSpecificOutput.permissionDecision, "deny");
  const allow = run("pre-tool-use", JSON.stringify({ cwd: root, tool_name: "Write", tool_input: { file_path: "app/a.py" } }));
  assert.equal(allow.status, 0);
  assert.equal(allow.stdout, "");
});

test("approve prompt cannot be bypassed by --status/--clear tricks", () => {
  const A = "node .housekeeper/bin/cli.mjs";
  for (const c of [
    `${A} approve --plan p.md --areas billing # --status`,
    `${A} approve --plan p--clear.md --areas billing`,
    `node .housekeeper/bin/cli.mjs 'approve' --plan p.md --areas billing`,
    `${A} approve --status && echo x`,
    `${A} approve --status; ${A} approve --plan p.md --areas billing`,
    `${A} approve --clear | cat`,
  ]) assert.equal(decision(bash(c)), "ask", c);
  assert.equal(bash(`${A} approve --status`), null);
  assert.equal(bash(`  ${A} approve --clear --root /tmp/x  `), null);
});

test("file tools asking on protection/config files", () => {
  for (const f of [
    ".housekeeper/safeguards.json",
    ".housekeeper/checks.json",
    ".housekeeper/bin/cli.mjs",
    ".housekeeper/packs/billing.md",
    ".housekeeper/baselines/a.json",
  ]) {
    const r = edit(f);
    assert.equal(decision(r), "ask", f);
    assert.match(reason(r), /housekeeper protection\/config file/);
  }
  assert.equal(edit(".housekeeper/profile.md"), null);
  assert.equal(decision(bash("echo x > .housekeeper/bin/cli.mjs")), "ask");
  assert.equal(decision(bash("sed -i '' s/a/b/ .housekeeper/safeguards.json")), "ask");
  assert.equal(decision(bash("rm .housekeeper/packs/x.md")), "ask");
  assert.equal(bash("cat .housekeeper/safeguards.json"), null);
});

test("file tool root comes from the target, not cwd", () => {
  reset();
  const r = preToolUse({ cwd: tmpdir(), tool_name: "Write", tool_input: { file_path: join(root, "app/billing/x.py") } }, { now: NOW });
  assert.equal(decision(r), "deny");
});

test("Bash cannot forge approval state via cd or node", () => {
  for (const c of [
    `cd .housekeeper && echo '{}' > .state/approval.json`,
    `echo '{}' > approval.json`,
    `node -e "writeApproval()"`,
  ]) assert.equal(decision(bash(c)), "deny", c);
});

test("case-insensitive filesystems cannot bypass matching", (t) => {
  if (!existsSync(join(root, "APP"))) return t.skip("case-sensitive filesystem");
  reset();
  assert.equal(decision(edit("APP/Billing/x.py", {}, { now: NOW })), "deny");
});

test("case variants and quoting tricks cannot bypass state/protection/approve rules", () => {
  reset();
  assert.equal(decision(edit(".housekeeper/.STATE/approval.json")), "deny");
  assert.equal(decision(edit(".housekeeper/BIN/x.mjs")), "ask");
  for (const c of [
    "node .housekeeper/bin/CLI.mjs approve --plan p.md --areas billing",
    "node .housekeeper/bin/cli.mjs appr\\ove --plan p.md --areas billing",
    'node .housekeeper/bin/cli.mjs app"rove" --plan p.md --areas billing',
  ]) assert.equal(decision(bash(c)), "ask", c);
  assert.equal(decision(bash("mkdir .STATE && echo {} > .STATE/Approval.json")), "deny");
  assert.equal(decision(bash("cd .housekeeper && mkdir .STATE && echo '{}' > .STATE/Approval.json")), "deny");
  assert.equal(decision(bash("sed -i '' s/a/b/ APP/Billing/charge.py")), "deny");
  assert.equal(bash("node .housekeeper/bin/cli.mjs approve --status"), null);
});

test("relative targets resolve against cwd for the sensitive check", () => {
  reset();
  const r = preToolUse({ cwd: join(root, "app"), tool_name: "Edit", tool_input: { file_path: "billing/x.py" } }, { now: NOW });
  assert.equal(decision(r), "deny");
  assert.equal(preToolUse({ cwd: join(root, "app"), tool_name: "Edit", tool_input: { file_path: "users.py" } }), null);
});

test("Bash: ratchet --update asks; ratchet without --update is allowed; state rule still wins", () => {
  const R = "node .housekeeper/bin/cli.mjs ratchet --baseline .housekeeper/baselines/ruff.json";
  const r = bash(`${R} --update -- ruff check`);
  assert.equal(decision(r), "ask");
  assert.match(reason(r), /baseline/i);
  assert.equal(decision(bash(`node .housekeeper/bin/CLI.mjs "ratchet" --baseline b.json '--update' -- ruff check`)), "ask");
  assert.equal(bash(`${R} -- ruff check`), null);
  assert.equal(decision(bash(`${R} --update -- ruff check > .housekeeper/.state/approval.json`)), "deny");
  assert.equal(decision(bash("node .housekeeper/bin/cli.mjs approve --plan p.md --areas billing")), "ask");
  assert.match(reason(bash("node .housekeeper/bin/cli.mjs approve --plan p.md --areas billing")), /approval/);
});

function withProject(areas, fn) {
  const r = mkdtempSync(join(tmpdir(), "cc-hook-p-"));
  mkdirSync(join(r, ".housekeeper"));
  writeFileSync(join(r, ".housekeeper", "safeguards.json"), JSON.stringify({ areas }));
  try {
    return fn({
      root: r,
      write: (file) => preToolUse({ cwd: r, tool_name: "Write", tool_input: { file_path: file } }, { now: NOW }),
      sh: (command) => preToolUse({ cwd: r, tool_name: "Bash", tool_input: { command } }, { now: NOW }),
    });
  } finally {
    rmSync(r, { recursive: true, force: true });
  }
}

test("plan and spec docs are never in a sensitive area", () => {
  withProject([{ id: "billing", paths: ["**/*billing*"], brief: "b.md" }], ({ root: r, write }) => {
    assert.equal(write("docs/housekeeper/plans/x-billing.md"), null);
    assert.equal(write("docs/superpowers/plans/billing-plan.md"), null);
    assert.equal(write("Docs/Housekeeper/plans/x-billing.md"), null);
    assert.equal(write(join(r, "docs/superpowers/specs/billing.md")), null);
    assert.equal(decision(write("app/billing_service.py")), "deny");
    assert.equal(decision(write("docs/other/billing.md")), "deny");
  });
});

test("removing or moving .housekeeper asks", () => {
  for (const c of ["rm -rf .housekeeper", "mv .housekeeper x", `rm -r ".housekeeper"`, "RM -RF ./.Housekeeper"]) {
    const r = bash(c);
    assert.equal(decision(r), "ask", c);
    assert.match(reason(r), /disables safeguards/, c);
  }
  assert.equal(bash("ls .housekeeper"), null);
  assert.equal(bash("git status"), null);
});

test("Claude settings edits ask", () => {
  for (const f of [".claude/settings.local.json", ".claude/settings.json", ".Claude/Settings.JSON"]) {
    const r = edit(f);
    assert.equal(decision(r), "ask", f);
    assert.match(reason(r), /hook and permission settings/, f);
  }
  assert.equal(edit(".claude/agents/x.md"), null);
  const r = bash("echo {} > .claude/settings.json");
  assert.equal(decision(r), "ask");
  assert.match(reason(r), /hook and permission settings/);
  assert.equal(bash("cat .claude/settings.json"), null);
});

test("user-level ~/.claude/settings*.json edits ask", () => {
  const home = mkdtempSync(join(tmpdir(), "cc-home-"));
  const prev = process.env.HOME;
  process.env.HOME = home;
  try {
    assert.equal(decision(edit(join(home, ".claude", "settings.json"))), "ask");
    assert.equal(decision(edit(join(home, ".claude", "settings.local.json"))), "ask");
    assert.equal(edit(join(home, ".claude", "notes.md")), null);
  } finally {
    process.env.HOME = prev;
    rmSync(home, { recursive: true, force: true });
  }
});

test("a new session (startup) clears the approval; resume, clear and compact keep it", () => {
  for (const source of ["resume", "clear", "compact"]) {
    writeApproval(root, { plan: "p.md", areas: ["billing"] }, NOW);
    assert.match(sessionStart({ cwd: root, source }).hookSpecificOutput.additionalContext, /uses housekeeper/);
    assert.equal(readApproval(root)?.plan, "p.md", source);
  }
  sessionStart({ cwd: root, source: "startup" });
  assert.equal(readApproval(root), null);
  reset();
});

test("SessionStart hook fires on startup, resume, clear and compact", () => {
  const cfg = JSON.parse(readFileSync(new URL("../plugins/housekeeper/hooks/hooks.json", import.meta.url), "utf8"));
  assert.equal(cfg.hooks.SessionStart[0].matcher, "startup|resume|clear|compact");
});

test("Bash: ** globs match by their longest literal segment", () => {
  const areas = [
    { id: "billing", paths: ["**/billing/**", "**/*billing*"], brief: "b.md" },
    { id: "migrations", paths: ["alembic/**"], brief: "m.md" },
  ];
  withProject(areas, ({ root: r, sh }) => {
    let res = sh("echo x > app/billing/a.py");
    assert.equal(decision(res), "deny");
    assert.match(reason(res), /billing/);
    res = sh("echo x > alembic/versions/1.py");
    assert.equal(decision(res), "deny");
    assert.match(reason(res), /migrations/);
    assert.equal(decision(sh("cp a.py ./alembic/env.py")), "deny");
    assert.equal(sh("cat app/billing/a.py"), null);
    assert.equal(sh("echo x > app/billing_report.txt"), null);
    assert.equal(sh("echo x > docs/housekeeper/plans/billing/x.md"), null);
    assert.equal(sh("echo x > ./docs/superpowers/billing/x.md"), null);
    assert.equal(sh(`echo x > ${r}/docs/superpowers/billing/x.md`), null);
    assert.equal(decision(sh("echo x > docs/housekeeper/a.md && echo y > app/billing/b.py")), "deny");
    // exempt prefixes must not hide traversal back into a sensitive area
    assert.equal(decision(sh("echo x > docs/superpowers/../../app/billing/a.py")), "deny");
    assert.equal(decision(sh("echo x > ./docs/superpowers/../../app/billing/a.py")), "deny");
    assert.equal(decision(sh(`echo x > ${r}/docs/housekeeper/../app/billing/a.py`)), "deny");
    assert.equal(decision(sh("cp a docs/superpowers/x&&cp a docs/superpowers/../../app/billing/b")), "deny");
    writeApproval(r, { plan: "p.md", areas: ["billing", "migrations"] }, NOW);
    assert.equal(sh("echo x > app/billing/a.py"), null);
    assert.equal(sh("echo x > alembic/versions/1.py"), null);
  });
});

test("Bash: exempt doc paths are stripped before static-prefix matching", () => {
  withProject([{ id: "billing", paths: ["docs/superpowers/billing/**"], brief: "b.md" }], ({ sh }) => {
    assert.equal(sh("echo x > docs/superpowers/billing/plan.md"), null);
  });
});

test("Bash: skipping git hooks with --no-verify or commit -n asks", () => {
  for (const c of [
    "git commit --no-verify -m x",
    "git commit -n -m x",
    "git commit -anm x",
    "git commit -nm x",
    "git commit -am x -n",
    "git push --no-verify",
    "git push origin main --no-verify",
    `git commit "--no-verify" -m x`,
    `git commit '-n' -m x`,
    "GIT COMMIT -N -m x",
    "git commit -m x --no-veri",
    "git add . && git commit -n -m x",
    "git -C sub commit -n -m x",
  ]) {
    const r = bash(c);
    assert.equal(decision(r), "ask", c);
    assert.equal(reason(r), "Skipping housekeeper's pre-commit checks needs human approval.", c);
  }
});

test("Bash: ordinary commits, pushes and -n elsewhere are allowed", () => {
  for (const c of [
    "git commit -m x",
    "git commit --amend --no-edit",
    "git log -n 5",
    "git push -n origin main",
    "git commit -m x && git log -n 5",
    // `-mn` is the message "n", not a no-verify flag
    "git commit -mn",
    // a quoted message is one argument; a -n inside it is text, not a flag
    `git commit -m "fix -n handling"`,
    `git commit -m 'fix -n handling'`,
  ]) assert.equal(bash(c), null, c);
});

test("Bash: a deny anywhere in the command beats any ask", () => {
  reset();
  for (const c of [
    "git commit -n -m x && echo x > app/billing/a.py",
    "git push --no-verify && echo x > app/billing/a.py",
    "node .housekeeper/bin/cli.mjs ratchet --update && echo x > app/billing/a.py",
    "rm -rf .housekeeper/x && echo x > app/billing/a.py",
  ]) {
    const r = bash(c);
    assert.equal(decision(r), "deny", c);
    assert.match(reason(r), /billing/, c);
  }
});

test("Bash: hook-skipping checks see through git global options and quoted bundles", () => {
  for (const c of [
    "git --no-pager commit --no-verify -m x",
    "git --no-pager commit -n -m x",
    `git commit "-nmskip the checks"`,
    `git commit '-nm skip it'`,
  ]) assert.equal(decision(bash(c)), "ask", c);
  assert.equal(bash(`git commit -m "fix -n handling"`), null);
  // `-u` takes a value: `-uno` is --untracked-files=no, not -n
  assert.equal(bash("git commit -uno -m x"), null);
});
