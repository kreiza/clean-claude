---
id: python
layer: technology
kind: language
versions: ">=3.10"
upstream: endoflife:python
checked: 2026-12-20
applies: ["**/*.py"]
summary: Python idioms and the LLM habits that make Python code noisy or fragile
detect:
  files: ["**/pyproject.toml", "**/requirements*.txt", "**/requirements/*.txt", "**/setup.py"]
---
## Idioms

- Modern typing on 3.10+: `list[str]`, `X | None`, `collections.abc.Iterator`. Use `typing.List`, `Optional` or `Dict` only if the codebase already does.
- Typed data at boundaries.
  - Internal records are `@dataclass(frozen=True, slots=True)`.
  - Validated I/O uses the project's model library (Pydantic).
  - A fixed set of values is an `Enum` (`StrEnum` on 3.11+), not string constants.
- `raise DomainError(...) from exc` when translating exceptions, so the cause stays in the traceback.
- `logger = logging.getLogger(__name__)` per module. Pass args lazily: `logger.info("paid %s", invoice_id)`, or use the project's structured logger. No `print` outside CLIs.
- Timezone-aware time: `datetime.now(UTC)` (3.11+) or `datetime.now(timezone.utc)`. `datetime.utcnow()` returns naive values and is deprecated in 3.12.
- `Decimal("10.00")` from strings, never `Decimal(10.0)`.
- Context managers (`with`) for anything that must be closed or released. Write a `@contextmanager` instead of try/finally repeated at call sites.
- Module-level functions are fine. Not everything needs a class. A class with one public method and no state is a function.

## LLM anti-patterns

- **Docstrings and comments that restate the code.** `def get_user(user_id): """Get the user by user ID."""`, plus `# Loop over items` above a loop. Delete them. Types and names already say it.
- **Bare `except:` or `except Exception: pass`.** Catch what you can handle. Let the rest propagate.
- **Mutable default arguments.** `def f(items=[])` or `def f(opts={})`. Use `None` and create the value inside, or `field(default_factory=list)` in dataclasses.
- **Untyped `dict` payloads** passed through several functions (`data["amount"]`, `payload.get("user")`). Make it a dataclass or a model at the first boundary.
- **Re-implementing the stdlib.** Hand-written chunking or grouping loops (`itertools.batched` on 3.12+, `groupby`), `os.path` string juggling (`pathlib`), manual memo dicts (`functools.cache`), manual `try/finally` locks (`with lock:`), manual counters (`collections.Counter`).
- **A growing `utils.py` / `helpers.py` / `common.py`.** Put a function next to its only caller, or in a module named for what it does (`money.py`, `pagination.py`).
- `isinstance` ladders where a dict dispatch, `match` or polymorphism fits. Also `type(x) == Foo`.
- `if len(items) > 0`, `if x == True`, `if x == None`. Use truthiness and `is None`.
- `global` state mutated from functions, and module-level objects with side effects at import (connections, clients, reading files).
- Wrapping every function in try/except to log and re-raise. Log once, at the edge.
- `from module import *`, and `__init__.py` files that re-export the whole package.

## When not to

- Don't add `Protocol`s, ABCs or generic `TypeVar` plumbing for a single implementation.
- Don't convert sync code to `async` unless every I/O call in the path has an async driver. Half-async is slower and blocks the loop.
- Don't add `__all__`, `__slots__` or `@property` wrappers by reflex. Use them where there is a public API or a measured need.
- Don't add `# type: ignore` to silence a checker. Fix the type or narrow it, and if you must ignore, name the error code and say why.
- Scripts, notebooks and one-off migrations can skip the layering and typing rigour. They still follow the comment rules.

## Checks

Ruff, via clean-claude's **ratchet**. Ruff has no native baseline, so existing violations are recorded in `.clean-claude/baselines/ruff.json` and only new ones fail.

```toml
# pyproject.toml, for a project with no ruff config yet. In an existing config keep its selection and
# extend-select only "B" (bug patterns), plus the framework pack's codes. No SIM/RET/C4: style families
# the project didn't choose make agents rewrite working code to satisfy the linter.
[tool.ruff.lint]
select = ["E", "F", "B", "UP"]
# If the project uses `ruff format` or black, the formatter owns line length:
ignore = ["E501"]
```

```json
{ "name": "ruff", "cmd": ["ruff", "check", "--output-format", "concise", "."], "baseline": ".clean-claude/baselines/ruff.json" }
```

- `UP` rewrites follow `requires-python` (or `target-version`). Check that it matches the real minimum.
- Run through the project's runner if it has one (`["uv", "run", "ruff", ...]`, `["poetry", "run", "ruff", ...]`).
- Type checking: add mypy or pyright **only if already present** in the project's dev dependencies or config. If it passes today, wire the one in use as a plain check. Don't introduce a second.
