---
id: backend-service
layer: domain
summary: Layering, dependency injection, transactions and error mapping for HTTP and RPC backend services
detect:
  files: ["**/pyproject.toml", "**/requirements*.txt", "**/requirements/*.txt", "**/package.json", "**/go.mod", "**/pom.xml", "**/build.gradle", "**/build.gradle.kts", "**/*.csproj", "**/Cargo.toml", "**/manage.py"]
  contains: [fastapi, flask, django, '"express"', '"fastify"', '"hono"', '"koa"', "@nestjs/core", "spring-boot-starter-web", "io.ktor", "github.com/gin-gonic/gin", "github.com/go-chi/chi", "github.com/labstack/echo", "Microsoft.NET.Sdk.Web", "axum", "actix-web", "rocket ="]
  paths: ["**/routers/**", "**/routes/**", "**/controllers/**", "**/api/**", "**/controller/**", "**/handlers/**", "**/handler/**", "**/endpoints/**"]
---
## Priorities

- **Transport → service → repository.**
  - The transport layer (router, controller, handler) parses input, calls one service function and serialises the result. It holds no business rules and no queries.
  - The service holds business rules and orchestrates repositories and clients.
  - The repository is the only layer that builds queries. It returns domain objects or rows, not HTTP responses.
- **Inject collaborators.** Sessions, settings, HTTP clients and the current user come in through the framework's DI or constructor arguments. Nothing below the transport layer imports a global session or reads the environment.
- **One unit of work per request or command.** The transaction opens and commits (or rolls back) in one place: the service or a unit-of-work wrapper. Repositories never commit. A request that fails halfway leaves no partial writes.
- **Idempotent handlers.** Anything a client, queue or webhook can retry (create, charge, send) takes an idempotency key or a natural unique key, and the DB enforces it. Retrying returns the original result instead of repeating the side effect.
- **Domain errors, mapped at the edge.** Services raise domain exceptions (`InvoiceNotFound`, `Overpayment`). One exception-handler table at the transport edge maps them to status codes. Services never raise HTTP errors.
- **Long-lived clients.** HTTP, DB and cache clients are created once at startup (lifespan or app factory), reused, and closed on shutdown. Every outbound call has a timeout.
- **Structured logging.** Log events with fields (`invoice_id`, `user_id`, `request_id`), not interpolated sentences. Never log secrets, tokens, passwords, full card or bank numbers, or whole request bodies.
- **Config in one typed object.** Load and validate it once at startup, then inject it. Fail fast on missing values.

## Relax

- **Thin CRUD may skip the service layer.** When a handler only delegates to one repository call, with no rules, no cross-entity writes and no side effects, it may call the repository directly. Record this in the project profile (`.clean-claude/`) so reviewers don't flag it, and add the service when the first rule shows up.
- **Services may own data access** when the project has no repository layer and its services consistently query the ORM. Keep the queries in the service (never in transport), and don't add a repository module for one feature: a single repository next to services that don't use one is less consistent, not cleaner. Introduce the layer project-wide, through `clean-audit`, if it's wanted.
- **No ports and adapters for a single database.** The repository *is* the abstraction. Don't add a `Repository` interface plus `SqlRepository` implementation, or a hexagonal `ports/` tree, unless there are really two backends.
- **No generic `BaseRepository[T]`** with ten methods when each repository needs two. Write the queries the service calls.
- **No CQRS, event bus or mediator** in a service with one database and one deployable.
- **Internal helpers** called only by validated code don't re-validate their inputs.

## LLM anti-patterns

- **Business logic and SQL in handlers.** The route function fetches rows, checks balances, computes totals, writes and commits. Every rule becomes untestable without HTTP, and the next endpoint copies it.

  ```python
  # Before: everything in the route
  @router.post("/invoices/{id}/pay")
  def pay(id: int, amount: float):
      row = session.execute(text(f"SELECT ... WHERE id = {id}")).fetchone()
      if row is None: raise HTTPException(404)
      ...
      session.commit()

  # After: the route is transport only
  @router.post("/invoices/{invoice_id}/payments", response_model=PaymentRead)
  def pay(invoice_id: int, body: PaymentCreate, billing: BillingDep, user: CurrentUser) -> PaymentRead:
      return billing.pay(invoice_id, body, actor=user)  # body carries amount, currency, idempotency_key
  ```

- **A new client per call.** `httpx.Client()`, `create_engine()` or `boto3.client()` inside a function body throws away connection pooling. They also leak sockets under load.
- **Catch-all swallowing.** `except Exception: log; return {"ok": False}` (or a 200) hides bugs and breaks transactions. Catch the specific error you can handle. Let the rest reach the global handler, which logs it and returns 500.
- **Scattered `os.environ` / `os.getenv`.** Config reads with ad-hoc defaults inside services and repositories. Missing values surface at 3 a.m. instead of at startup, and tests can't override them.
- **Commit-per-repository-call.** Each `repo.save()` commits, so a multi-step operation can't roll back.
- **Returning ORM rows or dicts straight from handlers.** This leaks internal columns and couples the API contract to the table layout. Return explicit response schemas.
- **Retry loops with no idempotency.** The model wraps a charge or an email send in `for attempt in range(3)`.
- **Validation duplicated in every layer** instead of once at the boundary, plus invariants enforced in the DB.
