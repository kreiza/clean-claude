#!/bin/sh
# housekeeper: install as .git/hooks/pre-commit and make it executable.
# .git/hooks is not committed, so each clone needs this step again.
exec node .housekeeper/bin/cli.mjs run-checks
