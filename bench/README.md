# Benchmark

Does housekeeper change what an agent writes? Same model, same prompt, same repo: one run with plain Claude Code, one with housekeeper installed and initialised.

Results in `results*/` were recorded before the project was renamed from clean-claude, so their diffs and logs use the old name and `.clean-claude/` paths.

## How a run works

1. Clone the repo at the task's base commit, outside the plugin directory.
2. **with** only: apply `setups/<repo>.patch`, the output of a real `clean-init` on that repo, answered as a user would.
3. Run `claude -p` with Sonnet, user settings off (no superpowers or other plugins), and the same tool allowlist in both arms.
4. When the agent asks for a sensitive-area approval, the harness plays the human: it runs `approve` with the plan and areas from the request and resumes the session.
5. Score the diff:
   - **Correctness:** hidden tests (the task's real PR tests, or black-box API tests) on a fresh database, plus the existing suite.
   - **Mechanics:** source lines added, DB calls added in transport files, new lint (ruff with one fixed neutral rule set, not the project's config), duplicated lines (jscpd), comment lines, tests added.
   - **Cost:** turns, dollars, time.
6. `judge.mjs`: Opus compares the two diffs blind, twice with the order swapped. A criterion counts only when both orders agree.

## Run it

```bash
docker run -d --name cc-bench-pg -e POSTGRES_PASSWORD=changethis -p 55432:5432 postgres:18
bench/pilot.sh fastapi-template 2   # every task, both arms, 2 runs each, then judge and report
node bench/report.mjs               # rewrites bench/results/REPORT.md
```

One run: `node bench/run.mjs <repo> <task> <with|without> <rep>`.

## Layout

- `repos.json`: per repo: source, pinned commit, environment, prep, test command, metric settings.
- `tasks/<repo>/<task>/`: `prompt.md`, `hidden/` (mirrors the repo; copied in only for scoring), optional `task.json` (`commit`, `setup_patch`).
- `setups/<repo>.patch`: the committed housekeeper setup for the **with** arm.
- `results/`: per-run `diff.patch`, `metrics.json`, `run.json`, plus `judge.json` per task and `REPORT.md`.

## Caveats

- Small samples. Treat single tasks as anecdotes; look at the direction across tasks and repos.
- Hidden tests check behaviour, not design. Design differences show in the mechanical metrics and the judge.
- The judge sees diffs without the housekeeper files, but a diff can still hint at which arm wrote it.
- Approvals are given automatically, so the cost of a human review isn't measured.
