---
id: go
layer: technology
kind: language
versions: ">=1.22"
upstream: endoflife:go
checked: 2026-12-20
applies: ["**/*.go"]
summary: Consumer-side interfaces, wrapped errors, context as the first parameter, goroutines that end and current-release idioms for Go, with golangci-lint (depguard layering) in SARIF and go vet
detect:
  files: ["**/go.mod"]
---
## Idioms

- **Write to the module's `go` line.** Read `go` (and `toolchain`) in `go.mod` first, and use no feature above it:

  | `go` line | Worth using |
  |---|---|
  | 1.22 | per-iteration loop variables (no `v := v`), `for i := range n`, method and wildcard `ServeMux` patterns |
  | 1.23 | range-over-func iterators (`iter.Seq`, `slices.Collect`, `maps.Keys`) |
  | 1.24 | generic type aliases, `t.Context()`, `for b.Loop()`, the `omitzero` JSON tag, `tool` directives in `go.mod` (no `tools.go`) |
  | 1.25 | `wg.Go(func() { ... })`, `testing/synctest` |
  | 1.26 | `new(expr)` (`Age: new(yearsSince(born))`), `errors.AsType[*NotFoundError](err)`, `go fix ./...` modernizers |
  | 1.27 | generic methods (they can't implement interface methods), `encoding/json/v2`, the `goroutineleak` pprof profile |

  Only 1.26 and 1.27 get security fixes; 1.25 left support in August 2026.
- **Accept interfaces, return structs.** Constructors return the concrete type (`func NewStore(db *sql.DB) *Store`). The package that *uses* a dependency declares the small interface it needs, next to the code that calls it:

  ```go
  // package billing (the consumer)
  type invoiceCounter interface {
  	Count(ctx context.Context, customerID string) (int, error)
  }
  func NewService(invoices invoiceCounter) *Service { ... }
  ```

  `*store.Invoices` satisfies it implicitly; the store package never imports or names it. Tests pass a fake struct, not a generated mock of a 12-method interface.
- **Errors are values; add context once per layer.** `return fmt.Errorf("load invoice %s: %w", id, err)`: lowercase, no "failed to", no trailing punctuation. Check with `errors.Is(err, ErrNotFound)` and `errors.AsType[*ValidationError](err)` (1.26; `errors.As` before). Declare sentinels as `var ErrNotFound = errors.New("invoice not found")` and error types for errors that carry data. Handle an error once: log it *or* return it.
- **`%w` makes the wrapped error part of your API.** Callers may now `errors.Is` against it. Use `%v` deliberately when the cause is an implementation detail (a driver error behind a store). errorlint flags every `%v` of an error, so mark the deliberate ones: `//nolint:errorlint // driver errors are not part of the store's API`. The reason is required, and `nolintlint` rejects the comment without it. Wrap the error value whose type implements `error`, not a pointer to it: with `go 1.27`, vet flags `%w` of `&e` when `E` implements `error` ("defeats errors.Is"), since type assertions and `errors.Is` checks for `E` then fail.
- **`panic` is for programmer errors**: impossible states and `Must*` helpers called at init (`regexp.MustCompile` at package level). Everything a caller or user can cause returns an `error`.
- **`ctx context.Context` is the first parameter** of every function that does I/O, blocks or calls something that does. Pass it down and don't store it in a struct. Use `context.TODO()` where a caller doesn't have one yet, never `nil`. `defer cancel()` right after `WithTimeout`/`WithCancel`. Work that must outlive the request gets `context.WithoutCancel(ctx)` (1.21), not `context.Background()`, so it keeps the request's values.
- **Every goroutine has an owner and an exit.** Whoever starts it waits for it: `errgroup.WithContext` (with `g.SetLimit(n)` for bounded fan-out), `wg.Go` (1.25) or `wg.Add` before the `go` statement. A goroutine blocked on a send nobody will receive leaks forever. Give the channel a buffer for every sender, or `select` on `ctx.Done()` next to the send.
- **Packages are named for what they provide.** Use `invoice`, `postgres`, `httpapi`, not `utils`, `common`, `helpers`, `models` or `types`. Names don't stutter: `invoice.Service`, not `invoice.InvoiceService`; `store.New`, not `store.NewStore`. Keep code that other modules shouldn't import under `internal/`.
- **Generics remove real duplication**: one algorithm or container used with several types. A function called with one type stays concrete. Reach for `slices`, `maps` and `cmp` before writing a helper.

## LLM anti-patterns

- **Java-style interfaces on the producer side:** `type InvoiceService interface` beside `type invoiceServiceImpl struct`, with a constructor returning the interface. Also `IStore` names, one interface per struct and mockgen for everything.
- **Error handling without information:**
  - bare `return err` through five layers, so the log says `sql: no rows in result set` with no call site;
  - `log.Printf(...); return err`, so the error is logged at every level;
  - `err.Error() == "not found"` or `strings.Contains(err.Error(), ...)`;
  - `err == ErrNotFound` on errors that may be wrapped;
  - `fmt.Errorf("...: %v", err)` where callers need `errors.Is`;
  - `errors.New(fmt.Sprintf(...))`.
- **`panic(err)` or `log.Fatal`** outside `main` and init. `log.Fatal` exits without running deferred calls.
- **Context misuse:**
  - `ctx` stored in a struct field;
  - `context.Background()` inside a request path, which drops cancellation and deadlines;
  - `ctx` not first, or missing on a function that queries a database;
  - `context.WithValue` carrying dependencies (the DB, a logger, config) or using a `string` key.
- **Fire-and-forget goroutines:**
  - `go send(email)` in a handler using `r.Context()`, which is cancelled once the handler returns;
  - a worker loop with no stop signal;
  - `time.Sleep` to "wait" for a goroutine;
  - `wg.Add(1)` inside the goroutine (vet's `waitgroup` check).
- **Pre-1.22 noise in new code:** `v := v` in loops, `interface{}` instead of `any`, `ioutil`, `sort.Slice` where `slices.SortFunc` fits, hand-written `contains`/`keys`/`min` helpers. `go fix ./...` (1.26) rewrites most of these.
- **Generic abstractions with one caller:** `Repository[T any]` interfaces, `Map/Filter/Reduce` helper packages, type parameters on a function used with one type.
- **Getters and Java naming:** `GetName()` for an exported field, `utils.go`, `constants.go`, `Manager`/`Helper` types, and `init()` that opens connections or reads files.

## When not to

- A producer-side interface is right when several implementations are the point (`io.Reader`, a plugin or driver contract, a library's extension point) or when a package deliberately exports only behaviour.
- Return an error unwrapped when the wrapper adds nothing a caller or reader needs (a one-line forwarding method).
- `panic` is fine for violated invariants inside a package that recovers at its boundary (parsers often do), and in tests.
- On an older `go` line, keep its idioms: no `wg.Go` below 1.25, no `errors.AsType` below 1.26.
- CLIs, libraries and workers without handler and store packages skip the depguard layering rule; keep the rest of the config.

## Checks

**golangci-lint v2, ratchet** (`format: "sarif"`, on stdout). The `standard` linters plus `errorlint` (`==` on errors, non-wrapping verbs), `containedctx` (context in a struct), `nolintlint` (every `//nolint` names its linter and gives a reason) and `depguard` (layering). This is the only depguard config: the go-http pack adds its rule to the same `rules` map.

```yaml
# .golangci.yml, next to go.mod
version: "2"
linters:
  default: standard # errcheck, govet, ineffassign, staticcheck, unused
  enable: [depguard, errorlint, containedctx, nolintlint]
  settings:
    nolintlint: { require-explanation: true, require-specific: true }
    depguard:
      rules:
        transport: # the only rule whose files cover handler packages
          list-mode: lax
          files: ["**/internal/handler/**", "**/internal/handlers/**", "**/internal/grpc/**", "!$test"]
          deny:
            - { pkg: "database/sql", desc: &p "transport calls services; only stores reach persistence" }
            - { pkg: "github.com/jackc/pgx", desc: *p }
            - { pkg: "github.com/jackc/pgconn", desc: *p }
            - { pkg: "github.com/jackc/pgerrcode", desc: *p }
            - { pkg: "github.com/lib/pq", desc: *p }
            - { pkg: "github.com/go-sql-driver/mysql", desc: *p }
            - { pkg: "github.com/mattn/go-sqlite3", desc: *p }
            - { pkg: "modernc.org/sqlite", desc: *p }
            - { pkg: "github.com/jmoiron/sqlx", desc: *p }
            - { pkg: "github.com/uptrace/bun$", desc: *p }   # not a bare prefix: bunrouter is a router
            - { pkg: "github.com/uptrace/bun/", desc: *p }
            - { pkg: "gorm.io/", desc: *p }
            - { pkg: "entgo.io/", desc: *p }
            - { pkg: "go.mongodb.org/mongo-driver", desc: *p }
            - { pkg: "github.com/redis/go-redis", desc: *p }
            # the project's persistence packages; its generated query package (sqlc, ent) goes here too
            - { pkg: "example.com/app/internal/store$", desc: *p }
            - { pkg: "example.com/app/internal/store/", desc: *p }
            - { pkg: "example.com/app/internal/repository$", desc: *p }
            - { pkg: "example.com/app/internal/repository/", desc: *p }
            - { pkg: "example.com/app/internal/db$", desc: *p }
            - { pkg: "example.com/app/internal/db/", desc: *p }
            - { pkg: "example.com/app/internal/database$", desc: *p }
            - { pkg: "example.com/app/internal/database/", desc: *p }
            - { pkg: "example.com/app/ent$", desc: *p }
            - { pkg: "example.com/app/ent/", desc: *p }
```

```json
{ "name": "golangci-lint", "cmd": ["golangci-lint", "run", "--output.sarif.path=stdout", "--show-stats=false", "./..."], "baseline": ".clean-claude/baselines/golangci-lint.json", "format": "sarif" }
```

- v2 flags: `--output.sarif.path=stdout` (v1's `--out-format` is gone). `--show-stats=false` is required: by default the `N issues:` summary follows the SARIF on stdout, and the ratchet can't parse it.
- URIs are relative to the config file's directory (`run.relative-path-mode: cfg`, the default), with no `uriBaseId`. For a module below the repo root, add `--path-mode=abs`; the ratchet turns absolute paths into repo-relative keys.
- Replace `example.com/app` with the module path, and the directories with the project's handler and store packages. `cmd/` (the composition root that opens the DB) is in no rule.
- depguard entries are plain string prefixes, not path segments: `github.com/jackc/pgx` also covers `pgx/v5` and `pgxpool`, and `database/sql` covers `database/sql/driver`. A bare `example.com/app/internal/store` would also deny `internal/storefront`. For the project's own packages, use the pair `pkg$` (the package itself) and `pkg/` (its subpackages). Globs are matched against absolute paths, so start each with `**/`.
- depguard checks direct imports only. A handler that reaches sqlc's `internal/db` through a helper package passes, so list every package that holds queries.
- A file matched by several rules must pass all of them. Keep each directory in exactly one rule, and add a new handler directory to `transport`'s `files` instead of writing a second rule for it. `!$test` lets handler integration tests open a real database.

**`go vet`, plain:** `{ "name": "go-vet", "cmd": ["go", "vet", "./..."] }`. It runs the full vet suite (`printf`, `copylocks`, `lostcancel`, `waitgroup`, `hostport`), and some checks follow the `go` line. Add it once vet is clean; until then the `govet` linter in the ratchet covers the same analyzers with a baseline.
