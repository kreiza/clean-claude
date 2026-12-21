<!-- housekeeper:start -->
## housekeeper

This section is managed by housekeeper. Edit it by re-running `clean-init`, or edit between the markers and keep the markers.

### Before coding

- Load the `using-housekeeper` skill before planning or writing code. It routes to the right housekeeper skill. If superpowers is active, keep its workflow.
- Read `.housekeeper/profile.md`: layers, conventions, reuse map, and the packs to load for the paths you touch.
- The project's conventions beat pack defaults.

### Layers

<!-- One line per layer: path, what lives there, what it may import. Example: -->
- `<app>/routers/`: transport only. Parse input, call one service, return a schema. No queries, no business rules.
- `<app>/services/`: business rules and the transaction boundary. Raise domain errors, never HTTP errors.
- `<app>/repositories/`: the only place that builds queries. Never commits.
- `<app>/models/`, `<app>/schemas/`: ORM models and API schemas. Any layer may import them.

### Reuse first

- Before adding a function, class, model, schema or module, search for an existing one by name, by concept, and in the profile's reuse map.
- State the result in one line: `Reusing <symbol> (<path>)` or `No existing <thing>; adding <symbol> in <path> because <reason>`.
- Don't add an abstraction the change doesn't need. Comments explain why, never what.

### Top idioms

<!-- At most 10 lines: the idioms this project relies on most. Example: -->
- `<idiom 1>` (e.g. inject sessions, settings and services with `Depends()` aliases from `<app>/deps.py`)
- `<idiom 2>` (e.g. amounts are `Decimal` with an explicit currency)
- `<idiom 3>`

### Sensitive areas

<!-- One line per area in .housekeeper/safeguards.json. Example: -->
- `billing`: `<paths>`. Read `docs/billing.md` before planning changes here.
- `auth`: `<paths>`

Before changing any of these, load the `clean-safeguard` skill: it runs a focused AI review and gets human approval for the plan. Never write `.housekeeper/.state/` yourself.

### Checks

Run before saying a change is done, and fix what fails:

```
node .housekeeper/bin/cli.mjs run-checks
```

After changing code, update `.housekeeper/profile.md` in the same change: new shared code in the reuse map, new folders in the layers, changed dependency versions in the packs table. If new sensitive code isn't covered by an area, or a dependency moved outside a pack's version range, tell the human.
<!-- housekeeper:end -->
