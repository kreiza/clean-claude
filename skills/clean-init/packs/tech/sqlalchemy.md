---
id: sqlalchemy
layer: technology
kind: library
versions: ">=2.0 <3.0"
upstream: pypi:sqlalchemy
checked: 2026-12-20
extends: [python]
applies: ["**/*.py"]
summary: SQLAlchemy 2.0 style, session ownership, repositories that don't commit, and N+1 avoidance
detect:
  files: ["**/pyproject.toml", "**/requirements*.txt", "**/requirements/*.txt"]
  contains: [sqlalchemy]
---
## Idioms

- **2.0 style:** use `select()`, `session.scalars(...)`, `session.execute(...)` and `session.get(Model, pk)`. Write bulk changes as `update(Model).where(...).values(...)`.
- **Typed models:** subclass `DeclarativeBase`, declare `Mapped[...]` columns with `mapped_column()`, and use `Mapped[X | None]` for nullable columns. Money columns are `Numeric` with a scale chosen for the currencies in use, or `BigInteger` minor units (see the postgresql pack). Timestamps are `DateTime(timezone=True)`.
- **Create the engine and `sessionmaker` once** at startup. Open one session per request through a dependency (see fastapi), and close it when the request ends.
- **Repositories take a session and never commit.** They `add`, `flush` (when they need a generated id), query, and return models or scalars.
- **The service owns the transaction.** It is the unit of work:

  ```python
  class InvoiceRepository:
      def __init__(self, session: Session) -> None:
          self.session = session

      def get_for_update(self, invoice_id: int) -> Invoice | None:
          return self.session.scalars(
              select(Invoice).where(Invoice.id == invoice_id).with_for_update()
          ).one_or_none()

  class BillingService:
      def __init__(self, session: Session, invoices: InvoiceRepository, payments: PaymentRepository) -> None:
          self.session, self.invoices, self.payments = session, invoices, payments

      def pay(self, invoice_id: int, body: PaymentCreate, actor: User) -> PaymentRead:
          invoice = self.invoices.get_for_update(invoice_id)
          if invoice is None:
              raise InvoiceNotFound(invoice_id)
          payment = invoice.apply_payment(body, actor)  # rule on the model; raises Overpayment
          self.payments.add(payment)
          self.session.commit()  # once, at the end of the unit of work
          return PaymentRead.model_validate(payment)
  ```

  By default the service calls `session.commit()` once, at the end of the unit of work. On an exception, the session dependency's `with SessionLocal() as session:` closes the session and rolls back (see fastapi). `with session.begin():` is an option only for sessions nothing has touched yet. It raises `InvalidRequestError` if a query already autobegan a transaction, which happens when `get_current_user` reads through the same request-scoped session. Pick one style per project.
- **Load eagerly to avoid N+1.** Use `selectinload()` for collections and `joinedload()` for many-to-one, on the query that needs them. Set `relationship(lazy="raise")` to turn accidental lazy loads into errors.
- **Concurrent updates** to balances or counters use `with_for_update()` or a guarded atomic update. Never read, modify in Python, then write.

  ```python
  result = session.execute(
      update(Invoice)
      .where(Invoice.id == invoice_id, Invoice.paid + amount <= Invoice.total)
      .values(paid=Invoice.paid + amount)
  )
  if result.rowcount != 1:
      raise Overpayment(invoice_id)
  ```

  Back the guard with `CHECK (paid <= total)` in the DB.
- **`expire_on_commit=False`** on the sessionmaker when objects are read after commit (always with `AsyncSession`).
- **`text()` only with bound parameters:** `text("... WHERE id = :id")` with `{"id": invoice_id}`.

## LLM anti-patterns

- **Legacy `session.query(Model).filter(...)`** in a 2.0 codebase, or mixed with `select()`.
- **`session.commit()` inside every repository method.** A multi-step operation can't roll back, and you get half-applied payments.
- **SQL built with strings.** `text(f"... WHERE id = {invoice_id}")`, `%` formatting or `.format()`. This is SQL injection, and it also defeats plan caching.
- **Lazy loads inside loops:** `for inv in invoices: inv.customer.name` issues one query per row.
- **A `Session()` constructed inside a repository or service**, or a module-level session object.
- **Swallowing `IntegrityError`.** Catch it only to translate a known constraint (by name) into a domain error.
- **Filtering in Python after `.all()`**, `len(session.scalars(...).all())` instead of `func.count()`, and `.first()` where exactly one row is expected (use `.one()` / `.one_or_none()`).
- **`Base.metadata.create_all()` at app startup** when the project has Alembic.
- **`session.refresh()` after every write** "to be safe".

## When not to

- Don't build a generic `BaseRepository[T]` or a custom `UnitOfWork` class hierarchy. The `Session` already is a unit of work.
- Don't hide simple queries behind hybrid properties or custom query classes.
- `text()` with bound params is fine for complex reporting SQL that is clearer in SQL. Keep it in the repository.
- Don't add `lazy="raise"` to an existing large codebase in one go. Apply it to new relationships, or one module at a time.

## Checks

import-linter `layers` contract: a native baseline via `ignored_imports`, run as a plain check (it shares the framework pack's `import-linter` entry: fastapi or flask).

```toml
[[tool.importlinter.contracts]]
name = "Transport -> service -> repository"
type = "layers"
layers = [
  "<project_pkg>.<transport_pkg>",   # routers (FastAPI) or blueprints (Flask)
  "(<project_pkg>.services)",        # parentheses: optional, the contract still runs if it doesn't exist yet
  "<project_pkg>.repositories",
]
ignored_imports = [
  # existing violations, e.g. "<project_pkg>.repositories.invoices -> <project_pkg>.services.billing",
]
```

- `layers` stops lower layers importing higher ones. It does **not** stop transport importing repositories directly. The framework pack's `forbidden` contract does, because it lists `<project_pkg>.repositories`. Thin-CRUD exceptions (backend-service `Relax`) go in that contract's `ignored_imports` and are recorded in the profile.
- A layer that isn't in parentheses must exist, or lint-imports fails with `Missing layer`. Wrap any layer the project doesn't have yet.
- Feature-package layouts (`<project_pkg>/billing/{router,service,repository}.py`) use `containers = ["<project_pkg>.billing", ...]` with `layers = ["router", "service", "repository"]`.
- `ignored_imports` needs import-linter ≥ 2.18. On older versions, use `ignore_imports`.
- Models and schemas modules sit outside the layers and may be imported by any of them.
