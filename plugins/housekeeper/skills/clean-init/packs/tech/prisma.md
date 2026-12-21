---
id: prisma
layer: technology
kind: library
versions: ">=6.0 <8"
upstream: npm:@prisma/client
checked: 2026-12-20
extends: [typescript]
applies: ["**/*.ts", "**/*.js", "**/*.prisma"]
summary: Prisma ORM 6/7 client lifetime, transactions, lean queries, safe raw SQL, migrations and Prisma kept inside repositories
detect:
  files: ["**/package.json", "**/schema.prisma"]
  contains: ["@prisma/client", "prisma"]
---
## Idioms

- **One `PrismaClient` per process**, created in one module (`db.ts`) or one Nest `PrismaService`, and injected into repositories. It owns a connection pool; it connects lazily on first query and is closed on shutdown with `$disconnect()`.
- **Know which client generation the project uses** (check `schema.prisma` and `package.json`):
  - **Prisma 7:** `generator client { provider = "prisma-client"; output = "../src/generated/prisma" }`, import from that output path, and pass a driver adapter. The datasource URL, migrations path and seed live in `prisma.config.ts`, and `.env` is not loaded automatically.

    ```ts
    import { PrismaPg } from "@prisma/adapter-pg";
    import { PrismaClient } from "./generated/prisma/client";
    export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
    ```

  - **Prisma 6:** `prisma-client-js` generating into `node_modules`, imported from `@prisma/client`, URL in the `datasource` block.
- **Repositories own every Prisma call** where the project has a repository layer (otherwise services do; see `backend-service` Relax), and translate known errors: `err instanceof Prisma.PrismaClientKnownRequestError` with `P2002` (unique violation) → `DuplicateInvoice`, `P2025` (record not found) → `InvoiceNotFound`. Services see domain errors, never Prisma codes.
- **Pick the transaction form by dependency:**
  - Nested writes (`create` with `items: { create: [...] }`) are already atomic. No transaction needed.
  - **Batch** `prisma.$transaction([a, b])` for independent writes that must succeed together.
  - **Interactive** `prisma.$transaction(async (tx) => ...)` when a later step depends on an earlier read. Every query inside uses `tx`, and repositories accept a `tx` argument (`Prisma.TransactionClient`) so the service can run several of them in one unit. Defaults: `timeout` 5 s, `maxWait` 2 s. Do no network calls or slow work inside; send emails and webhooks after it returns.
- **Atomic updates instead of read-modify-write:** `data: { paidMinor: { increment: amount } }`, or a guarded `updateMany({ where: { id, version }, data: { ..., version: { increment: 1 } } })` and check `count === 1` (optimistic locking). Pair limits with a DB `CHECK` constraint added in a migration.
- **Fetch what the caller needs.** `select` for list and read endpoints, `include` only for relations that are used, `omit` (GA since 6.2, or globally on the client) for secrets such as `passwordHash`. Paginate with `take` plus a cursor or `skip`.
- **Batch instead of looping:** `findMany({ where: { id: { in: ids } } })`, `createMany`, or one `include`. Prisma's dataloader batches `findUnique` calls issued in the same tick (GraphQL resolvers, the fluent API); an `await` per row in a `for` loop is one query per row.
- **Raw SQL only as tagged templates:** `` prisma.$queryRaw`SELECT ... WHERE id = ${id}` ``, composed with `Prisma.sql` and `Prisma.join(ids)`. Values become bound parameters. Prefer TypedSQL (`prisma/sql/*.sql`) where the project uses it.
- **Generated types are the reuse map:** `Invoice`, `Prisma.InvoiceGetPayload<{ include: { items: true } }>`, `Prisma.InvoiceCreateInput`. Derive DTOs from them; don't redeclare models by hand.
- **Money:** `Decimal` columns come back as `Prisma.Decimal` (a decimal.js `Decimal`); keep them decimal, or store integer minor units in `BigInt`/`Int`. Never `Number(decimal)` for amounts. Services and DTOs that do arithmetic use `decimal.js` (or the project's money module) directly, not `Prisma.Decimal`, so they need no runtime Prisma import.
- **Migrations:** `prisma migrate dev --name <change>` locally, commit `prisma/migrations/**`, and run `prisma migrate deploy` in the release pipeline. On Prisma 7, `migrate dev` no longer runs `generate` or the seed; run `prisma generate` and `prisma db seed` explicitly.

## LLM anti-patterns

- **`new PrismaClient()` per request, per repository or per file.** Each one opens its own pool and exhausts DB connections. In dev servers with hot reload, cache the instance on `globalThis` the way the project already does.
- **`$connect()`/`$disconnect()` around every query**, or `$disconnect()` at the end of a request handler.
- **`prisma` instead of `tx` inside an interactive transaction.** That query runs outside the transaction and survives the rollback.
- **HTTP calls, emails or queue publishes inside `$transaction(async ...)`**, holding a connection and a lock and then hitting the 5 s timeout.
- **`$queryRawUnsafe` or `$executeRawUnsafe` with interpolation** (`` `... WHERE email = '${email}'` ``), and `Prisma.raw(userInput)`. SQL injection. `Unsafe` is acceptable only with bound placeholders (`$1` on PostgreSQL, `?` on MySQL) for trusted SQL text.
- **`db push` in deploy scripts, Dockerfiles or against shared databases.** It records no migration history and can drop data (`--accept-data-loss`). `migrate dev` and `migrate reset` in production are worse.
- **Editing an applied migration file** instead of adding a new one.
- **`findMany()` with no `select`** on wide tables returned straight to clients, and deep `include` chains "to be safe".
- **`await prisma.x.findUnique` in a loop** over ids, or `create` in a loop where `createMany` fits.
- **Reading a balance, adding in JS and writing it back.** Lost updates under concurrency.
- **Prisma calls in route handlers or controllers.** Keep them in services, or in repositories where the project has them. Services that call Prisma directly are fine in a project without a repository layer; don't introduce one for a single feature.
- **Mixing generations:** importing `@prisma/client` in a project generating `prisma-client` into `src/generated`, Prisma 6 constructor options (`datasources`, `datasourceUrl`) on Prisma 7, or `$use` middleware (removed in 7; use `$extends`).
- **`findFirst` where `findUnique` fits** (unique field); `findUniqueOrThrow` and then catching it to return `null`.

## When not to

- Don't wrap Prisma in a generic `BaseRepository<T>` with `findAll`/`findById`/`create`. Prisma's model API already is that; feature repositories expose domain queries.
- `db push` is fine for prototypes, throwaway local databases and per-run test databases.
- Seeds, one-off scripts and data migrations may call the client directly.
- Small internal lookups don't need hand-picked `select`s.
- Raw SQL for reporting queries that are clearer in SQL is fine. Keep it in the repository, as a tagged template or TypedSQL.
- **Prisma 8** (release candidate in December 2026) replaces `$transaction` with `db.transaction(...)` and changes the client API. It is outside this pack's range; `clean-research` handles it.

## Checks

Layering via the typescript pack's ESLint config and its `eslint` entry (ratchet, `eslint-json`); no second checks.json entry. Only repositories and the client module use Prisma at runtime.

- **Transport:** the Prisma patterns are **merged into** the typescript pack's `TRANSPORT_FORBIDDEN` list (`@prisma/client`, `**/generated/prisma/**`, `**/db`, `**/prisma`, `**/lib/prisma*`, each with `.js`/`.ts`), not placed in a separate object: a second object matching route or controller files would replace that object's `no-restricted-imports`. If the client module has another name, add it to that list.
- **Services:** one more object, scoped to service files. **Only when this pack is loaded**, also add `ignores: ["src/**/*.service.{ts,js}"]` to the react or vue client-UI object and to the nextjs transport object, if those packs are loaded. The globs then stay disjoint, and a service file gets this rule whatever the order. Without prisma, those objects keep covering service files:

```js
{
  files: ["src/services/**", "src/**/*.service.{ts,js}"],
  ignores: ["src/**/prisma.service.{ts,js}"],
  rules: {
    "no-restricted-imports": ["error", { patterns: [{
      group: [
        "@prisma/client", "@prisma/client/*", "**/generated/prisma/**",
        "**/db", "**/db.js", "**/db.ts", "**/prisma", "**/prisma.js", "**/prisma.ts", "**/lib/prisma*",
        "**/prisma.service", "**/prisma.service.js", "**/prisma.service.ts",
      ],
      allowTypeImports: true,   // generated types may flow into services and DTOs
      message: "Services use repositories; only repositories use Prisma at runtime.",
    }] }],
  },
},
```

Schema validation, **plain**:

```json
{ "name": "prisma-validate", "cmd": ["npx", "prisma", "validate"] }
```

- On Prisma 7 the CLI loads `prisma.config.ts`, and `env("DATABASE_URL")` throws when the variable is unset. Read `process.env.DATABASE_URL` there if validation must run without a database URL.
- Migration drift (CI, needs a database): after `prisma migrate deploy`, run `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --exit-code` (Prisma 7). Exit 2 means the schema changed without a migration. Prisma 6 has no `--from-config-datasource`; it takes the database URL directly (see `prisma migrate diff --help` for the installed version).
