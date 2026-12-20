---
id: pydantic
layer: technology
kind: library
versions: ">=2.0 <3.0"
upstream: pypi:pydantic
checked: 2026-12-20
extends: [python]
applies: ["**/*.py"]
summary: Pydantic v2 API, separate input and output schemas, and typed settings
detect:
  files: ["**/pyproject.toml", "**/requirements*.txt", "**/requirements/*.txt"]
  contains: [pydantic]
---
## Idioms

- **The v2 API.**
  - Config goes in `model_config = ConfigDict(...)`.
  - Validators are `@field_validator` / `@model_validator`, as `@classmethod`s for `mode="before"` and field validators.
  - Dump with `model_dump()` / `model_dump_json()`, parse with `model_validate()` / `model_validate_json()`.
  - For lists or unions that aren't a model, use `TypeAdapter`.
- **Separate schemas per direction:**

  ```python
  class InvoiceBase(BaseModel):
      customer_id: int
      currency: Currency

  class InvoiceCreate(InvoiceBase):
      model_config = ConfigDict(extra="forbid")
      lines: list[LineCreate]

  class InvoiceUpdate(BaseModel):
      model_config = ConfigDict(extra="forbid")
      due_date: date | None = None

  class InvoiceRead(InvoiceBase):
      model_config = ConfigDict(from_attributes=True)
      id: int
      total: Decimal
      created_at: datetime
  ```

  Server-owned fields (`id`, `total`, `status`, `owner_id`, `is_admin`) appear only on `Read`.
- **PATCH:** apply `body.model_dump(exclude_unset=True)`, so omitted fields aren't overwritten with `None`.
- **Constraints as types:** write `Annotated[Decimal, Field(gt=0, max_digits=..., decimal_places=...)]` or `EmailStr` instead of a validator that re-checks. Reuse the `Annotated` alias (`PositiveAmount`).
  - `decimal_places` is an explicit project choice that matches the currencies in use (JPY 0, USD 2, KWD 3), not a reflexive 2.
  - Unit prices and rates usually need more places.
- **Settings come from `pydantic-settings`.** Subclass `BaseSettings` with `model_config = SettingsConfigDict(env_prefix="APP_", env_file=".env")`. Expose it through an `@lru_cache`d `get_settings()` that is injected as a dependency. Type secrets as `SecretStr`.

## LLM anti-patterns

- **v1 API in a v2 project:**
  - `class Config:`, `orm_mode = True`, `@validator`, `@root_validator`.
  - `.dict()`, `.json()`, `.parse_obj()`, `.from_orm()`, `__fields__`.
  - Importing `BaseSettings` from `pydantic`. In v2 it lives in `pydantic-settings`.
- **One schema reused for input and output.** Clients can then set `id`, `status` or `is_admin` (mass assignment), and responses echo write-only fields such as `password`.
- **ORM models used as API schemas,** returned as-is or with `response_model=OrmModel`. If the project uses SQLModel, keep `table=True` models out of request and response signatures and use separate non-table models.
- **v2 optional semantics.** `x: Optional[int]` without a default is *required* in v2, just nullable. Write `x: int | None = None` for optional fields.
- **Validators doing I/O** (DB lookups, HTTP). Existence and uniqueness checks belong in the service and the DB.
- **`float` for money fields.** Use `Decimal` (pydantic serialises it as a string in JSON).
- **`model_dump()` → dict → `Model(**d)`** round-trips between layers. Use `model_validate(obj, from_attributes=True)` or `model_copy(update=...)`.

## When not to

- Don't use Pydantic models for internal values passed between service functions. A dataclass is enough there. Validate at the boundary only.
- Don't write a `field_validator` for what a type or `Field` constraint already expresses.
- Keep inheritance shallow: one `*Base` with `Create` / `Update` / `Read`. No four-level schema hierarchies or generic schema factories.
- Don't add `extra="forbid"` to `Read` schemas or to models parsing third-party payloads (webhooks). Upstream will add fields.

## Checks

No dedicated mechanical check in v1. The python pack's ruff config does not detect v1-style Pydantic calls, so reviewers check for them.

If mypy is already configured, add `plugins = ["pydantic.mypy"]` to its config.
