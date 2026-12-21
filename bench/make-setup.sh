#!/usr/bin/env bash
# Regenerate a repo's housekeeper setup with the current plugin: init proposal, then the standard answer.
# usage: bench/make-setup.sh <repo> <commit> <workdir>   (workdir: a full clone, deps installed)
# Then finish as the human: move anything init left in .housekeeper/pending/, record baselines,
# run-checks, commit, and `git format-patch -1 --stdout > bench/setups/<repo>.patch`.
set -eu
repo=$1; commit=$2; work=$3
plugin="$(cd "$(dirname "$0")/../plugins/housekeeper" && pwd)"
answer=$(cat "$plugin/bench/setups/answer.md")
cd "$work" && git checkout -q "$commit"
common=(--plugin-dir "$plugin" --setting-sources project,local --model sonnet --output-format json)
read_tools=(Read Grep Glob Skill WebFetch WebSearch "Bash(node:*)" "Bash(ls:*)" "Bash(cat:*)" "Bash(git ls-files:*)" "Bash(find:*)" "Bash(grep:*)" "Bash(uv run:*)" "Bash(.venv/bin/ruff:*)" "Bash(.venv/bin/python:*)" "Bash(.venv/bin/lint-imports:*)" "Bash(go:*)" "Bash(./mvnw:*)" "Bash(npx:*)" "Bash(npm run:*)")
claude -p "set up housekeeper in this repository" "${common[@]}" --allowedTools "${read_tools[@]}" --max-budget-usd ${PROPOSE_BUDGET:-6} > ../$repo-propose.json
sid=$(node -e 'console.log(require(process.argv[1]).session_id)' "$PWD/../$repo-propose.json")
claude -p "$answer" --resume "$sid" "${common[@]}" --allowedTools "${read_tools[@]}" Edit Write "Bash(mkdir:*)" "Bash(mktemp:*)" "Bash(git status:*)" "Bash(git diff:*)" "Bash(uv add:*)" "Bash(uv lock:*)" --max-budget-usd ${APPLY_BUDGET:-8} > ../$repo-apply.json
node -e 'for (const f of process.argv.slice(1)) { const j = require(f); console.log(`== ${f}: $${j.total_cost_usd}`); console.log(j.result) }' "$PWD/../$repo-propose.json" "$PWD/../$repo-apply.json"
