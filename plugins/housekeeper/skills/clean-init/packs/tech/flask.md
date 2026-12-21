---
id: flask
layer: technology
kind: framework
versions: ">=3.0 <4"
upstream: pypi:flask
checked: 2026-12-20
extends: [python]
applies: ["**/*.py"]
summary: App factory, blueprints, factory-initialised extensions and edge validation for Flask services
detect:
  files: ["**/pyproject.toml", "**/requirements*.txt", "**/requirements/*.txt"]
  contains: [flask]
---
## Idioms

- **App factory.** `create_app(config=None)` builds the app, loads config, initialises extensions, registers blueprints and error handlers, and returns it. Nothing else creates a `Flask` instance. Tests call `create_app({"TESTING": True, ...})` and use `app.test_client()`.

  ```python
  # <project_pkg>/db.py: the extension object, created without an app
  db = SQLAlchemy(model_class=Base)

  # <project_pkg>/__init__.py
  def create_app(config: Mapping[str, Any] | None = None) -> Flask:
      app = Flask(__name__)
      app.config.from_object("<project_pkg>.config.Settings")
      app.config.from_prefixed_env()  # FLASK_* env vars (2.1+)
      if config:
          app.config.from_mapping(config)
      db.init_app(app)
      app.register_blueprint(invoices.bp)
      app.register_error_handler(DomainError, domain_error)
      return app
  ```

- **Extensions initialised in the factory.** Create them at module level with no app (`db = SQLAlchemy()`, `login_manager = LoginManager()`), call `ext.init_app(app)` in `create_app`. Keep `db` in its own module rather than a shared `extensions.py`, so the layering check can forbid it without forbidding `limiter` or `login_manager`.
- **One blueprint per feature,** with `url_prefix` set on the `Blueprint` or at `register_blueprint`. Route modules import `current_app`, never the app object.
- **Validation at the edge.** The view turns `request.get_json()` / `request.args` into a typed object before calling the service: with marshmallow (`Schema().load`) or pydantic (`Model.model_validate`) **only if the project already uses one**, otherwise a small explicit parse function. Services receive typed values, never `request`.
- **Domain errors mapped once:** services raise `InvoiceNotFound` (a `NotFound` domain error), and `app.register_error_handler(DomainError, handler)` (or `@bp.app_errorhandler`) maps it to 404 through one status table. Views use `abort()` only, for transport failures; services never call it. `db.get_or_404` is a query (a view calling it imports `db`/models), so it belongs only to the thin-CRUD exception below.
- **Return dicts or lists** for JSON (lists since 2.2), with `(body, 201)` for creates. `jsonify` is only needed for other top-level types.
- **Flask-SQLAlchemy 3.x:** `db.session.execute(db.select(Invoice).where(...))`, `db.session.get(Invoice, id)`. `Invoice.query` is the legacy interface. The session is removed at app-context teardown; the service commits.
- **`g` holds per-request resources only** (the current user, a lazily opened connection), set in `before_request` or a loader and cleaned up in `teardown_appcontext`.

## LLM anti-patterns

- **A module-level `app = Flask(__name__)` imported everywhere** (`from app import app, db`). It causes circular imports between app, models and routes, and makes test configs impossible. Use the factory, `current_app` and blueprints.
- **Extensions bound at import:** `db = SQLAlchemy(app)` or `Migrate(app, db)` next to a global app. Bind in the factory with `init_app`.
- **`g` or module globals as a parameter bag.** Stashing `g.invoice`, `g.amount` to pass data between functions, or a module-level dict of per-user state (shared across threads). Pass arguments.
- **Queries and commits in view functions:** `Invoice.query.filter_by(...)`, `db.session.add(...)`, `db.session.commit()` inside `@bp.post`. Move them to a service and a repository.
- **Unvalidated input:** `request.json["amount"]`, `float(request.form["amount"])` for money, `request.args.get("page")` used as a string. Parse at the edge into typed values (`Decimal` for money).
- **Removed APIs:** `@app.before_first_request` and `app.json_encoder` (removed in 2.3; do setup in the factory, customise `app.json`), `FLASK_ENV` (removed in 2.3; use `flask run --debug`), `from flask import Markup, escape` (removed in 3.0; import from `markupsafe`).
- **`app.run(debug=True)`** in committed code, and a hardcoded `SECRET_KEY`. Debug mode comes from `--debug` locally; secrets come from the environment.
- `jsonify({...})` around every dict, and a hand-written `try/except` in every view returning error JSON.

## When not to

- A single-file app with a few routes (a webhook receiver, an internal tool) can keep a module-level `app` and no blueprints. Move to the factory when tests need different config or a second feature arrives.
- Don't add marshmallow, pydantic, Flask-RESTX or flask-smorest just for validation if the project doesn't use them. Don't add a second validation library next to the existing one.
- Don't add a DI container (Flask-Injector, dependency-injector). Construct services in the view or in a small factory function.
- Thin CRUD may call a repository (or `db.get_or_404`) directly from the view (backend-service Relax); record each such import in `ignored_imports` below.
- Don't make views `async def` for performance. Flask still runs each request in a worker thread; async views only help when they await several I/O calls concurrently.

## Checks

Ruff (ratchet, extends the python pack's config):

```toml
[tool.ruff.lint]
extend-select = ["S201"]  # debug=True passed to app.run
```

S201 only resolves `app = Flask(...); app.run(debug=True)`. It misses `create_app().run(debug=True)`, so review `run.py`/`wsgi.py` entry points by hand.

import-linter. This is a **native baseline** mechanism: existing violations go in `ignored_imports` (one line each, delete as they're fixed), so it runs as a plain check without the ratchet.

```toml
[tool.importlinter]
root_package = "<project_pkg>"
include_external_packages = true  # required to forbid sqlalchemy and flask_sqlalchemy
exclude_type_checking_imports = true  # `if TYPE_CHECKING:` model imports for annotations are fine

[[tool.importlinter.contracts]]
name = "Blueprints don't touch the database, models or repositories"
type = "forbidden"
source_modules = ["<project_pkg>.blueprints"]
forbidden_modules = ["sqlalchemy", "flask_sqlalchemy", "<project_pkg>.<db_module>", "<project_pkg>.models", "<project_pkg>.repositories"]
allow_indirect_imports = true  # blueprints -> services -> repositories -> db is the intended path
ignored_imports = [
  # existing violations, e.g. "<project_pkg>.blueprints.billing -> <project_pkg>.<db_module>",
  # thin-CRUD exceptions (backend-service Relax), each also recorded in the profile:
  # "<project_pkg>.blueprints.tags -> <project_pkg>.repositories.tags",
]
```

```json
{ "name": "import-linter", "cmd": ["lint-imports"] }
```

- `<project_pkg>.models` is forbidden because with Flask-SQLAlchemy a model import is a query handle (`Invoice.query`, `db.session` via the model).
- Feature-package layouts (`<project_pkg>/invoices/routes.py`) use `source_modules = ["<project_pkg>.*.routes"]` instead.
- `ignored_imports` needs import-linter ≥ 2.18. On older versions, use `ignore_imports`.
- Use the project's runner: `["uv", "run", "lint-imports"]` or `["poetry", "run", "lint-imports"]`. Bare `lint-imports` works only where the project venv is active, because the package must be importable.
