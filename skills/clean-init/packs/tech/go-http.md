---
id: go-http
layer: technology
kind: framework
versions: ">=5 <6"
upstream: go:github.com/go-chi/chi/v5
checked: 2026-12-20
extends: [go]
applies: ["**/*.go"]
summary: Thin handlers, middleware and request context, and the router-or-ServeMux choice for Go HTTP services (net/http, chi, gin, echo), with the depguard rule that keeps services and stores free of routers
detect:
  files: ["**/go.mod"]
  contains: ["github.com/go-chi/chi", "github.com/gin-gonic/gin", "github.com/labstack/echo"]
---
## Idioms

- **Use the router the module already requires.** Check `go.mod`: chi v5 keeps plain `http.Handler`s, gin and echo have their own context types. Echo v5 changed the handler signature to `func(c *echo.Context) error` (v4: `echo.Context`, an interface). Don't add a router to a service that has none.
- **No router: `net/http.ServeMux` (Go 1.22+)** has methods and wildcards, which covers most services:

  ```go
  mux := http.NewServeMux()
  mux.HandleFunc("GET /invoices/{id}", h.getInvoice) // id := r.PathValue("id")
  mux.HandleFunc("POST /invoices", h.createInvoice)  // GET also matches HEAD
  mux.HandleFunc("GET /static/", h.static)           // trailing slash: prefix match; "/{$}" matches "/" only
  ```

  The most specific pattern wins, and two patterns that overlap with neither more specific panic at registration. A wrong method gets a `405` with an `Allow` header. Reach for chi when you need route groups with their own middleware stacks or sub-router mounting.
- **A handler is decode → call one service method → encode.** It parses path, query and body into a request struct, validates the shape, calls the service with `r.Context()` and maps the result or the error to a response. One `writeError(w, err)` maps domain errors with `errors.Is`/`errors.AsType` to status codes, so handlers don't each grow a `switch`.
- **Handlers are methods on a struct holding their dependencies** (`type InvoiceHandler struct{ billing *billing.Service }`), wired in `main` or a `routes.go`. No package-level `var db *sql.DB`.
- **Middleware for cross-cutting concerns:** request IDs, logging, auth, panic recovery, timeouts, CORS and CSRF (`http.CrossOriginProtection`, 1.25). Use the `func(http.Handler) http.Handler` shape, which works with `ServeMux` and chi. Order matters: recovery and request ID outermost, auth before the routes that need it.
- **Request-scoped values via context, sparingly:** the authenticated principal, the request ID, a trace span. Use an unexported key type with typed accessors (`auth.UserFrom(ctx)`). Dependencies (DB, logger, config) are struct fields, never context values.
- **`http.ListenAndServe(addr, mux)` has no timeouts.** Build an `http.Server` with at least `ReadHeaderTimeout`.
- **Graceful shutdown:** `signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)`, run `srv.ListenAndServe()` in a goroutine, and after `<-ctx.Done()` call `srv.Shutdown` with its own timeout context. `ListenAndServe` returns `http.ErrServerClosed` on shutdown, which is not a failure. Close the DB pool after `Shutdown` returns.

## LLM anti-patterns

- **Fat handlers:** SQL, transactions, pricing rules and outbound calls inside `func(w, r)`; the service layer exists but the handler bypasses it with `h.db`.
- **Missing `return` after writing an error:** `http.Error(w, ...)` and then falling through to `w.WriteHeader(200)` or a second encode (`superfluous response.WriteHeader call`).
- **Headers after the body:** `w.Header().Set` or `w.WriteHeader` after `w.Write`/`json.NewEncoder(w).Encode`, where they are ignored.
- **Router context leaking downward:**
  - `*gin.Context`, `*echo.Context` or `http.ResponseWriter`/`*http.Request` passed into services. Pass `c.Request.Context()` (gin), `c.Request().Context()` (echo) or `r.Context()` plus plain arguments.
  - `*gin.Context` used in a goroutine: gin reuses it after the handler returns; use `c.Copy()` or extract the values first.
- **Goroutines that outlive the request** with `r.Context()` (cancelled once the handler returns) or with no owner at all. Hand the work to a queue or a worker the server owns and shuts down.
- **Error leakage:** `http.Error(w, err.Error(), 500)` sends driver and SQL messages to clients. Log the error with the request ID and send a generic message.
- **`json.NewDecoder(r.Body).Decode(&v)`** with no size cap and no check for trailing data, plus `DisallowUnknownFields` sprinkled on some endpoints and not others. Use one decode helper.
- **Third-party routers added** to a Go 1.22+ service whose routes `ServeMux` handles, or `gorilla/mux` in new code.
- **Middleware that does business work** (loading the invoice, checking its balance) instead of only auth, limits and context values.

## When not to

- A health check or a static redirect may live inside `routes.go` with no service behind it.
- `ServeMux` lacks route groups and per-group middleware. If the service already uses chi, gin or echo, follow it; don't migrate as a drive-by.
- A thin CRUD endpoint may call the store directly if the project records that choice (see backend-service's Relax). Then add its handler directory to the go pack's `transport` rule `files` as a negated glob, in the same PR.
- Services without HTTP (consumers, CLIs) skip this pack's rules but keep the go pack's.

## Checks

**Layering, in the go pack's golangci-lint ratchet:**
- **Transport → persistence:** the go pack's `transport` rule already covers handler packages. Don't add a second rule for them.
- **Services and stores → transport:** this pack adds one rule over a disjoint file set. It keeps routers and handler packages out of services and stores, so dependencies point inward. `net/http` isn't denied, because services may call other APIs with `http.Client`.

```yaml
# .golangci.yml: linters.settings.depguard.rules gets one more key, next to `transport`
        core: # service and store packages; never list a handler directory here
          list-mode: lax
          files: ["**/internal/service/**", "**/internal/store/**", "!$test"]
          deny:
            - { pkg: "github.com/go-chi/chi", desc: &r "services and stores take plain arguments, not routers" }
            - { pkg: "github.com/gin-gonic/gin", desc: *r }
            - { pkg: "github.com/labstack/echo", desc: *r }
            - { pkg: "example.com/app/internal/handler$", desc: &i "dependencies point inward: handlers import services, never back" }
            - { pkg: "example.com/app/internal/handler/", desc: *i }
            - { pkg: "example.com/app/internal/handlers$", desc: *i }
            - { pkg: "example.com/app/internal/handlers/", desc: *i }
            - { pkg: "example.com/app/internal/grpc$", desc: *i }
            - { pkg: "example.com/app/internal/grpc/", desc: *i }
```

- `transport` lists handler directories (`handler`, `handlers`, `grpc`), and `core` lists service and store directories. Keep them disjoint: depguard checks a file against every rule whose globs match it, so a file in both would also be held to the other layer's deny list. Use directory globs only; a suffix glob such as `**/*_handler.go` would also match files inside `internal/service/`.
- Rename the directories and `example.com/app` to the project's. A project that groups by feature (`internal/invoice/handler.go`, `internal/invoice/store.go`) can't separate layers by directory. Split each feature into `handler`/`store` subpackages first, or skip the rule and rely on review.

No extra checks.json entry: this rule runs in the go pack's `golangci-lint` ratchet.

Freshness tracks chi only (`upstream: go:github.com/go-chi/chi/v5`, `versions` is chi's range). Re-check the gin and echo idioms by hand when you bump `checked`.
