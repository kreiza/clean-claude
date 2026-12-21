---
id: cli-tool
layer: domain
summary: Exit codes, stdout and stderr, help, scriptable non-interactive behaviour and config precedence for command-line tools
detect:
  files: ["**/pyproject.toml", "**/package.json", "**/go.mod", "**/Cargo.toml"]
  contains: ['"typer', "typer =", '"click"', '"click>', '"click<', '"click=', '"click~', '"click[', '"click;', '"click >', '"click <', '"click ~', "click =", "github.com/spf13/cobra", "clap", "commander", "yargs"]
---
## Priorities

- **Exit codes are the API for scripts.** `0` only on success. Non-zero on every failure, including partial failure ("3 of 10 files failed"). Usage errors (bad flag, missing argument) get the framework's usage code (usually `2`). If the tool documents more codes, map them to the failure modes a caller would branch on, and keep them stable.
- **stdout is for data, stderr is for people.**
  - Results go to stdout so they pipe: `tool list | grep x`. Progress, logs, warnings, prompts and errors go to stderr.
  - Machine-readable output on request (`--json`, or `--format`), with a stable shape. Human output may change; JSON output is a contract.
  - Colour, spinners and progress bars only when the stream is a TTY; off when `NO_COLOR` is set non-empty, `TERM=dumb`, or `--no-color`.
- **`--help` works everywhere.** `-h`/`--help` on the root and every subcommand, with a one-line description, the usage line, the flags and an example. A missing required argument prints short usage plus a pointer to `--help`, on stderr, exit 2. `--version` prints the version.
- **Scriptable and idempotent.**
  - Every prompted value is also settable by a flag or argument. Prompt only when stdin is a TTY; with `--no-input`/`--yes` or no TTY, fail with a message naming the flag instead of hanging.
  - Re-running a command converges: "create" with an existing target is a clear error or a no-op (`--exist-ok`), not a duplicate. Destructive commands confirm on a TTY and take `--force`/`--yes` for scripts. Offer `--dry-run` for bulk or remote changes.
  - Read from stdin when the input argument is `-` or input is piped.
- **Config precedence: flags > environment > project config > user config > system config > defaults.** Resolve it in one place, once, then pass the resolved values down. Secrets come from a file (`--password-file`), stdin or a credential store; from env only if the project accepts the leak risk (env is inherited by child processes and ends up in logs and crash dumps). Never from a flag value (it ends up in shell history and `ps`).
- **Errors a user can act on.** One line saying what failed and what to do ("config file not found at ~/.tool.toml; run `tool init`"), not a stack trace. Full traceback behind `--verbose`/`--debug` or an env var.
- **Fast start.** Import heavy modules lazily inside the command that needs them; `tool --help` shouldn't load the whole dependency tree.
- **Signals.** Ctrl-C exits promptly with a non-zero code (130 by convention) and leaves no half-written files: write to a temp file and rename.

## Relax

- **No service/repository layers for small tools.** A command function that parses arguments, calls a few plain functions and prints is the right shape. Split out a core module when the logic gets tested on its own or a second front end (library API, another command) needs it.
- **No DI containers or plugin frameworks** until there is a second implementation to plug in.
- **No typed settings class** for three flags; the argument parser's parsed result is the config.
- **Backend-service rules don't apply:** no transactions-per-request, no HTTP error mapping, no long-lived client pools for a process that runs for two seconds.
- **One-off internal scripts** (`scripts/seed.py`) don't need the full CLI contract; anything other people or CI run does.

## LLM anti-patterns

- **`print` debugging left in:** `print("DEBUG", x)` or `console.log(data)` on stdout, which corrupts piped and `--json` output. Diagnostics go to stderr through the logger, gated by `--verbose`.
- **Swallowing errors with exit 0:** `except Exception as e: print(e)` and falling off the end, `catch (e) { console.error(e) }` with no `process.exitCode = 1`, `fmt.Println(err); return` in `main`. The script calling the tool thinks it worked.
- **Interactive prompts with no non-interactive path:** `input()`/`inquirer`/`dialoguer` prompts that hang in CI. No `--yes`, no TTY check.
- **Errors printed to stdout** and normal output to stderr, or both mixed so neither can be piped.
- **Calling `sys.exit`/`process.exit`/`os.Exit` deep inside helpers**, so the code can't be reused or tested and deferred cleanup is skipped. Return errors up to `main` and exit once there.
- **Config read ad hoc:** `os.getenv` in several modules with different defaults, env overriding an explicit flag, or a config file silently ignored when malformed.
- **Breaking the output contract:** renaming JSON keys or columns, or changing exit codes, as a refactor.
- **Ignoring the framework's features:** hand-parsing `sys.argv`, hand-written help text that drifts from the real flags, custom `--version` handling when the parser provides it.
