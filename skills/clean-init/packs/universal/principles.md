---
id: principles
layer: universal
summary: Operational meaning of KISS, DRY, YAGNI, SOLID, separation of concerns and least surprise, with when-not-to limits
---
## Principles

Each line is what the principle asks of a diff. The limits are under `When not to`.

- **KISS:** pick the most direct design that handles the cases that actually exist. A reader should follow the control flow without jumping across files.
- **DRY:** one *rule* in one place. A tax rate, a status transition or a permission check lives in a single function. Similar-looking code is not a rule.
- **YAGNI:** build for the current task. No flags, plugin hooks, config keys or parameters for callers that don't exist yet.
- **SOLID:**
  - **S:** a module changes for one reason. Split when two unrelated changes keep touching the same unit, not when it gets long.
  - **O:** add a case by adding code next to the others (a dict entry, a new handler), not by editing a shared `if` chain in five places.
  - **L:** a subclass honours the parent's contract. If it has to raise `NotImplementedError` or ignore arguments, it shouldn't be a subclass.
  - **I:** callers depend on the few methods they use. Pass the narrow thing (a session, a function) rather than a whole service object.
  - **D:** high-level code receives its collaborators (session, client, clock, settings) instead of constructing or importing globals. That is the test seam.
- **Separation of concerns:** transport, business rules and persistence change for different reasons, so they live in different places. Business rules don't know about HTTP status codes or SQL.
- **Least surprise:** names say what the code does. Functions don't mutate their arguments or hit the network unless the name says so. Follow the project's existing patterns over your preferred ones.

## When not to

- **DRY:** don't merge code that looks alike but changes for different reasons, such as two validators that happen to share three lines today. Wait for three real uses before extracting a helper. A wrong abstraction costs more than duplication.
- **SOLID (O, D):** no interface, `Protocol` or abstract base for a single implementation, unless it's a test seam you actually use or a process boundary (external API, message queue, payment provider).
- **SRP:** don't split a 30-line cohesive function into five one-caller helpers. Extract when a piece has its own name in the domain, or a second caller.
- **YAGNI:** it doesn't excuse skipping things the task already implies: input validation, transactions, error handling at boundaries.
- **KISS:** simple doesn't mean flattening the project's layering. A handler that writes SQL "because it's shorter" breaks the structure the next change relies on.
- **Least surprise:** if the project's convention is worse than the textbook, follow the convention and raise it separately. Don't mix styles in one codebase.

## Comments

- Comment *why*: a constraint, a workaround with its ticket, a non-obvious invariant. Never restate *what* the next line does.
- No commented-out code. Delete it; git keeps history.
- Docstrings only on public APIs (exported functions, library entry points, endpoints whose docs are generated). Skip them on private helpers whose name and types already say it.
- No banner comments, section dividers or `# end of function`.
- Don't leave notes to the reviewer or narrate the change (`# changed to use the new service`). That belongs in the commit message.

```python
# Bad
# Get the user by id
user = repo.get(user_id)

# Good
# Stripe retries for 3 days; dedupe on event id, not on payload.
if events.seen(event.id):
    return
```
