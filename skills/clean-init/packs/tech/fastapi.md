---
id: fastapi
layer: technology
kind: framework
versions: ">=0.100 <1.0"
upstream: pypi:fastapi
checked: 2026-12-20
extends: [python]
applies: ["**/*.py"]
summary: Thin routers, Depends-based wiring and edge error mapping for FastAPI services
detect:
  files: ["**/pyproject.toml", "**/requirements*.txt", "**/requirements/*.txt"]
  contains: [fastapi]
---
## Idioms

- **Thin routers:** parse (path, query and body models) → call one service method → return a response schema. Typically 3–8 lines.
- **`Depends()` for everything injected:** DB session, current user, settings and services. Declare `Annotated` aliases once in `deps.py` (or `dependencies.py`) and reuse them.

  ```python
  def get_session() -> Iterator[Session]:
      with SessionLocal() as session:  # close() rolls back whatever wasn't committed
          yield session

  SessionDep = Annotated[Session, Depends(get_session)]
  SettingsDep = Annotated[Settings, Depends(get_settings)]

  def get_billing(session: SessionDep) -> BillingService:
      return BillingService(session, InvoiceRepository(session), PaymentRepository(session))

  BillingDep = Annotated[BillingService, Depends(get_billing)]
  CurrentUser = Annotated[User, Depends(get_current_user)]

  @router.post("/invoices/{invoice_id}/payments", status_code=201)
  def pay(invoice_id: int, body: PaymentCreate, billing: BillingDep, user: CurrentUser) -> PaymentRead:
      return billing.pay(invoice_id, body, actor=user)
  ```

- **Declare the response type:** a return annotation or `response_model=`, with a dedicated `*Read` schema. Use `status_code=201` on creates and `204` on deletes.
- **Domain exceptions mapped once.** Services raise `InvoiceNotFound` and similar. Register handlers through `FastAPI(exception_handlers={...})` or `app.add_exception_handler`, using one status table in the transport layer:

  ```python
  STATUS = {InvoiceNotFound: 404, PaymentConflict: 409, Overpayment: 409}
  async def domain_error(request: Request, exc: DomainError) -> JSONResponse:
      status = next((STATUS[t] for t in type(exc).__mro__ if t in STATUS), 400)  # subclasses too
      return JSONResponse({"detail": str(exc)}, status_code=status)
  app = FastAPI(lifespan=lifespan, exception_handlers={DomainError: domain_error})
  ```

- **`lifespan`** (an async context manager) creates and closes shared clients (engine, `httpx.AsyncClient`) and stores them on `app.state`. `@app.on_event` is deprecated.
- **One `APIRouter` per feature** (`routers/invoices.py`), with `prefix` and `tags` set on the router or at `include_router`, not repeated on every path.
- **Tests override dependencies** with `app.dependency_overrides[get_session] = ...`, not by monkeypatching module globals.
- **Sync vs async:**
  - A `def` endpoint runs in the threadpool, which is correct with a sync SQLAlchemy `Session`.
  - Use `async def` only when everything awaited below it is async (`AsyncSession`, `httpx.AsyncClient`).

## LLM anti-patterns

- **SQL or business rules in route functions.** Queries, balance checks, status transitions and `commit()` inside `@router.post`. Move them to a service and a repository.
- **`HTTPException` raised from services or repositories.** It couples domain code to HTTP and makes services unusable from workers and CLIs. Raise domain errors and map them at the edge.
- **A module-global session:** `session = sessionmaker(bind=engine)()` at import, shared by every request and thread. After one failed transaction it's poisoned for everyone. Use a per-request session via `Depends`.
- **Blocking calls inside `async def`.** A sync DB session, `requests`, `time.sleep` or file I/O stalls the whole event loop. Make the endpoint `def`, or go async end to end.
- **ORM objects returned directly.** This leaks columns and triggers lazy loads during serialisation (or `MissingGreenlet` with async). Convert to a `Read` schema (`PaymentRead.model_validate(obj)`).
- **Dependencies called by hand** (`session = get_session()`) or `Depends` buried in service constructors. Only route signatures and other dependencies use `Depends`.
- **`try/except` in every route** to build `JSONResponse`s. Use the exception-handler table instead.
- **`await request.json()` + manual dict access** instead of a body model.
- **`BackgroundTasks` for work that must not be lost** (charges, emails with legal weight). It dies with the process. Use the project's queue.
- **Settings read with `os.getenv` inside routes.** Inject `SettingsDep` instead.

## When not to

- Don't add a DI container library (dependency-injector, punq) on top of `Depends`.
- Don't write class-based "controller" or "view" wrappers around routers.
- A tiny service (a handful of routes, one feature) can keep routes in `main.py`. Split into routers when a second feature arrives.
- Don't make every endpoint `async def` "for performance". With sync I/O it's slower.
- Don't set both `response_model=` and an identical return annotation (ruff `FAST001`).

## Checks

Ruff (ratchet, extends the python pack's config):

```toml
[tool.ruff.lint]
extend-select = ["FAST"]  # FAST001 redundant response_model, FAST002 non-Annotated Depends, FAST003 unused path param

[tool.ruff.lint.flake8-bugbear]
# Keeps B008 from flagging `= Depends(...)` defaults in code not yet on Annotated
extend-immutable-calls = [
  "fastapi.Depends", "fastapi.Security", "fastapi.Query", "fastapi.Path", "fastapi.Body",
  "fastapi.Header", "fastapi.Cookie", "fastapi.Form", "fastapi.File",
]
```

`FAST` requires ruff ≥ 0.10. FAST001 and FAST002 have been stable since 0.8.0, and FAST003 since 0.10.0.

import-linter. This is a **native baseline** mechanism: existing violations go in `ignored_imports` (one line each, delete as they're fixed), so it runs as a plain check without the ratchet.

```toml
[tool.importlinter]
root_package = "<project_pkg>"
include_external_packages = true  # required to forbid sqlalchemy

[[tool.importlinter.contracts]]
name = "Routers don't touch the database or repositories"
type = "forbidden"
source_modules = ["<project_pkg>.routers"]
forbidden_modules = ["sqlalchemy", "<project_pkg>.<db_module>", "<project_pkg>.repositories"]
allow_indirect_imports = true  # routers -> services -> repositories -> sqlalchemy is the intended path
ignored_imports = [
  # existing violations, e.g. "<project_pkg>.routers.billing -> <project_pkg>.<db_module>",
  # thin-CRUD exceptions (backend-service Relax), each also recorded in the profile:
  # "<project_pkg>.routers.tags -> <project_pkg>.repositories.tags",
]
```

```json
{ "name": "import-linter", "cmd": ["lint-imports"] }
```

- Keep `get_session` and the other providers in `<project_pkg>.deps`, outside `routers`, so routers depend on aliases rather than on `sqlalchemy`.
- `ignored_imports` needs import-linter ≥ 2.18. On older versions, use `ignore_imports`.
- Use the project's runner: `["uv", "run", "lint-imports"]` or `["poetry", "run", "lint-imports"]`. Bare `lint-imports` works only where the project venv is active, because the package must be importable.
