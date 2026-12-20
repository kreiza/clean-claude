---
id: django
layer: technology
kind: framework
versions: ">=5.2 <7"
upstream: pypi:django
checked: 2026-12-20
extends: [python]
applies: ["**/*.py", "**/templates/**/*.html"]
summary: Managers as the query layer, explicit transactions and N+1-free views for Django and the Django ORM (plus DRF if used)
detect:
  files: ["**/pyproject.toml", "**/requirements*.txt", "**/requirements/*.txt", "**/manage.py"]
  contains: [django]
---
## Idioms

- **Managers and querysets are the query layer.** Named, chainable queries live on a custom `QuerySet` exposed with `as_manager()` (or `Manager.from_queryset`). Views and services call `Invoice.objects.overdue().for_customer(c)`, not raw `filter()` chains repeated across views.

  ```python
  class InvoiceQuerySet(models.QuerySet):
      def overdue(self):
          return self.filter(status=Invoice.Status.OPEN, due_at__lt=timezone.now())
      def with_lines(self):
          return self.select_related("customer").prefetch_related("lines")

  class Invoice(models.Model):
      objects = InvoiceQuerySet.as_manager()
  ```

- **Rules about one model go on the model** (`invoice.mark_paid()`), rules spanning models or apps, or with side effects (payments, emails, other apps' data), go in a `services.py` function. Read-only queries reused across apps can go in `selectors.py`. Follow whichever of these the project already uses.
- **Transactions where the unit of work is.** `@transaction.atomic` (or `with transaction.atomic():`) wraps the service function that does the multi-row write, not each `save()`. Side effects that must only happen after commit (emails, tasks, webhooks) go in `transaction.on_commit(...)`. If `ATOMIC_REQUESTS = True` is set, every view is already one transaction: don't nest atomics for the same purpose.
- **Concurrent updates.** Counters and balances use `F()` (`Account.objects.filter(pk=pk).update(balance=F("balance") - amount)`) or `select_for_update()` inside `atomic` for read-check-write. `select_for_update()` evaluated outside a transaction raises `TransactionManagementError`.
- **Load relations up front.** `select_related` for FK and one-to-one, `prefetch_related` (with `Prefetch("lines", queryset=...)` to filter or order) for reverse FK and M2M. On 6.1+, `.fetch_mode(models.FETCH_PEERS)` batches lazy loads and `.fetch_mode(models.FETCH_RAISE)` makes them raise. Both cover only forward FKs, one-to-ones (both directions), deferred fields and generic relations, not reverse-FK or M2M loops, and are set per queryset or as a manager default, not project-wide. Catch reverse-FK/M2M loops with `assertNumQueries`.
- **Constraints in the database.** `Meta.constraints` (`UniqueConstraint`, `CheckConstraint`) and `db_default` (5.0+) instead of `clean()`-only checks; `TextChoices`/`IntegerChoices` for enumerated fields.
- **Settings split:** `settings/base.py`, `dev.py`, `production.py` (or one module reading env vars via the project's library, e.g. django-environ). Secrets and `DEBUG` come from the environment. Code reads `from django.conf import settings`, never `from <project_pkg> import settings`.
- **Async views (4.1+ ORM):** use the `a`-prefixed methods (`await Invoice.objects.aget(pk=pk)`, `async for x in qs`). Sync ORM calls in an async view raise `SynchronousOnlyOperation`; wrap unavoidable sync code in `sync_to_async`.
- **Background work:** Django 6.0+ has `django.tasks` (`@task`, `.enqueue()`), but its built-in backends are for dev and tests only. Use the project's queue (Celery, RQ, a `django.tasks` production backend).
- **If DRF is used:**
  - Viewsets set `queryset`/`get_queryset()` with the `select_related`/`prefetch_related` the serializer needs.
  - Serializers validate and shape data. `create()`/`update()` delegate to a service when the write has rules or side effects.
  - `fields = [...]` explicitly in `ModelSerializer`; permissions through `permission_classes`, not checks inside the view body.

## LLM anti-patterns

- **Fat views.** A view that loads, validates, computes totals, writes three models and sends an email. Move rules to the model or a service; the view parses the request, calls one thing and renders.
- **Business logic in signals.** `post_save` receivers that charge cards, create related rows or call other apps. The Django docs warn that signals "can quickly lead to code that is hard to understand, adjust and debug". Call the code directly from the service. `bulk_create`, `update()` and `DB_CASCADE` (6.1) don't send them, so the logic silently doesn't run.
- **Business logic in serializers or forms.** Payments, notifications or cross-app writes inside `serializer.save()`, `validate_*` or `form.save()`. They validate and map; the service acts.
- **N+1 queries.** Looping over `Invoice.objects.all()` and touching `invoice.customer.name`, or a `SerializerMethodField` / template loop that queries per row. Templates and serializers hold no queries: the view or viewset prepares the queryset.
- **Read-modify-write races.** `obj.balance -= amount; obj.save()` under concurrent requests loses updates. Use `F()` or `select_for_update()`. Also `save()` without `update_fields` overwrites columns another request just changed.
- **`transaction.atomic` misplaced:** around a single `save()`, around the whole view "to be safe", or missing around a multi-model write. Or an email sent inside the atomic block, which goes out even if the transaction rolls back.
- **A repository layer over the ORM** (`InvoiceRepository.get_by_id()` wrapping `Invoice.objects.get`). In Django, managers are the repository.
- **`Model.objects.get()` without handling `DoesNotExist`** in views. Use `get_object_or_404` in views; raise a domain error in services.
- When the rows themselves aren't used: `len(qs)` to count (`.count()`), `if qs:` to test existence (`.exists()`), and `[x.id for x in qs]` (`values_list("id", flat=True)`).
- `on_delete=models.CASCADE` by reflex, including on financial or audit records that must survive their parent (`PROTECT`).
- Hardcoded `SECRET_KEY`, `DEBUG = True` or `ALLOWED_HOSTS = ["*"]` in the settings that production uses.
- Editing an applied migration, or `RunPython` importing models directly instead of `apps.get_model()`.

## When not to

- **Plain Django apps don't need services.py.** If a view's work is one model method or one manager call, call it from the view. Add `services.py` when a rule spans models or apps, or has side effects. The import-linter contract below only applies once the project uses service modules.
- Don't add a repository or unit-of-work layer, a DI container or ports and adapters on top of the ORM. The backend-service pack's repository layer maps to managers here.
- **Signals are for decoupled apps:** a reusable or third-party app reacting to models it doesn't own (`user_logged_in`, cache invalidation, audit logs). Inside one project, call the code directly.
- Don't convert views to async unless the path awaits real async I/O. Sync views with the sync ORM are fine under ASGI or WSGI.
- Don't split settings into many files for a project with one deployment; env vars in one `settings.py` are fine.
- Django ≥ 6.0 needs Python ≥ 3.12; Django 5.2 (LTS) supports 3.10–3.14. Don't use newer APIs on a 5.2 project: `django.tasks` and `SECURE_CSP` need 6.0, fetch modes and `MAILERS` need 6.1.

## Checks

Ruff (ratchet, extends the python pack's config):

```toml
[tool.ruff.lint]
extend-select = ["DJ"]  # DJ001 null=True on string fields, DJ003 locals() in render, DJ006/DJ007 ModelForm exclude/__all__, DJ008 no __str__, DJ012 model member order, DJ013 @receiver not outermost
```

System checks, **plain**, against the production settings module. Security findings are warnings, so `--fail-level WARNING` is what makes them fail. Silence deliberate exceptions in `SILENCED_SYSTEM_CHECKS` with a comment (e.g. `security.W008` when TLS ends at the proxy). CI must supply dummy env values for required secrets.

```json
{ "name": "django-check-deploy", "cmd": ["python", "manage.py", "check", "--deploy", "--fail-level", "WARNING", "--settings", "<project_pkg>.settings.production"] }
```

Point `--settings` at whatever module production loads (one `settings.py` reading env vars works too).

import-linter, **only where the project uses service modules**. Views may use their own app's models and managers, but reach other apps through those apps' `services`/`selectors`. **Native baseline:** existing violations go in `ignored_imports`; `allowed_imports` holds the intended same-app access, one line per app: add a line when you add an app.

```toml
[tool.importlinter]
root_package = "<project_pkg>"

[[tool.importlinter.contracts]]
name = "Views reach other apps through their services, not their models"
type = "forbidden"
source_modules = ["<project_pkg>.*.views"]
forbidden_modules = ["<project_pkg>.*.models", "<project_pkg>.*.managers", "<project_pkg>.*.querysets"]
allow_indirect_imports = true  # views -> other_app.services -> other_app.models is the intended path
allowed_imports = [
  "<project_pkg>.billing.** -> <project_pkg>.billing.**",  # one line per app: its views use its own models
  "<project_pkg>.accounts.** -> <project_pkg>.accounts.**",
]
ignored_imports = [
  # existing violations, e.g. "<project_pkg>.billing.views -> <project_pkg>.accounts.models",
]
```

```json
{ "name": "import-linter", "cmd": ["lint-imports"] }
```

- Use the project's runner: `["uv", "run", "lint-imports"]` or `["poetry", "run", "lint-imports"]`. Bare `lint-imports` works only where the project venv is active, because the package must be importable.
- `ignored_imports` and `allowed_imports` need import-linter ≥ 2.18. On older versions, use `ignore_imports` for both lists and set `unmatched_ignore_imports_alerting = "none"` in that contract: an app whose views never import its own models leaves its `allowed_imports` line unmatched, which fails the contract.
- Apps at the repo root instead of under one package: `root_packages = ["billing", "accounts"]` and patterns like `"*.views"`, `"billing.** -> billing.**"`.
- Add DRF modules to `source_modules` if they're separate (`"<project_pkg>.*.api"`, `"<project_pkg>.*.viewsets"`).
- Query-free templates and serializers have no import-level check; review them, and use `assertNumQueries` in tests (`FETCH_RAISE` on 6.1+ misses reverse-FK and M2M loops).
