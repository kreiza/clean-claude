#!/bin/sh
# clean-claude: install as .git/hooks/pre-commit and make it executable.
# .git/hooks is not committed, so each clone needs this step again.
exec node .clean-claude/bin/cli.mjs run-checks
