---
id: ef-core
layer: technology
kind: library
versions: ">=8 <12"
upstream: nuget:Microsoft.EntityFrameworkCore
checked: 2026-12-20
extends: [csharp]
applies: ["**/*.cs"]
summary: DbContext lifetime, projections and AsNoTracking for reads, no N+1, reviewed migrations and parameterised raw SQL for EF Core 8–11
detect:
  files: ["**/*.csproj"]
  contains: [Microsoft.EntityFrameworkCore]
---
## Idioms

- **One `DbContext` per unit of work.** `AddDbContext<AppDbContext>` registers it as scoped, one per request in ASP.NET Core. It is not thread-safe, so never run two queries on the same context at once (no `Task.WhenAll` over it). Singletons, `BackgroundService`s and parallel work use `AddDbContextFactory<AppDbContext>()` and `await using var db = await factory.CreateDbContextAsync(ct);` for each unit. `AddDbContextPool` is for measured hot paths only, and the context must hold no per-request state.
- **Reads project to what the caller needs:**

  ```csharp
  var rows = await db.Invoices
      .Where(i => i.CustomerId == customerId)
      .OrderByDescending(i => i.IssuedAt)
      .Select(i => new InvoiceSummary(i.Id, i.Number, i.Total, i.Lines.Count))
      .Take(50)
      .ToListAsync(ct);
  ```

  Projections into DTOs aren't tracked and fetch only the selected columns. When you need whole entities read-only, add `.AsNoTracking()`. Load tracked entities only to change them, then call `SaveChangesAsync(ct)` once per unit of work.
- **Related data, explicitly:** `Include`/`ThenInclude` (filtered includes are fine) or a projection. Several collection `Include`s on one query multiply rows (cartesian explosion); use `.AsSplitQuery()` there, with a deterministic `OrderBy`.
- **Set-based writes (7+):** `ExecuteUpdateAsync(s => s.SetProperty(i => i.Status, InvoiceStatus.Void), ct)` and `ExecuteDeleteAsync(ct)` run one statement without loading rows. They bypass the change tracker, interceptors and `SaveChanges` events (audit, soft delete), so check the project doesn't rely on those for that entity. From 10, the setter can be a block lambda with conditional `SetProperty` calls.
- **Raw SQL is parameterised:**
  - `db.Invoices.FromSql($"SELECT * FROM invoices WHERE number = {number}")` (7+) turns every hole into a `DbParameter`. So does `db.Database.ExecuteSql($"...")`.
  - `db.Database.SqlQuery<T>($"...")` (8+) returns scalars and unmapped types.
  - `FromSqlRaw`/`ExecuteSqlRaw` are only for SQL built from trusted fragments (an identifier from a whitelist), with values still passed as `{0}` parameters.
- **Version-specific features:**
  - Complex types, with `.ToJson()` for JSON columns from 10, instead of owned types for value objects.
  - Named query filters (10+): `HasQueryFilter("SoftDelete", b => !b.IsDeleted)` and `IgnoreQueryFilters(["SoftDelete"])`.
  - `LeftJoin`/`RightJoin` (10+).
  - Migration locking and `UseSeeding`/`UseAsyncSeeding` for seed data (9+).
- **Migrations are code you review.** Run `dotnet ef migrations add <Name>`, then read the generated `Up`/`Down`. A property rename is often scaffolded as drop + add column, which loses data; change it to `RenameColumn`. Data backfills go in `migrationBuilder.Sql(...)`. Ship with a migration bundle (`dotnet ef migrations bundle`) run as a one-shot deploy step, or with `dotnet ef migrations script --idempotent` when a DBA reviews the SQL. From 11, the snapshot records `LastMigrationId`, so divergent branches conflict at merge. Resolve that by re-creating one migration, not by hand-editing the snapshot.
- **Entities are classes with identity,** not records. Use `required` or nullable reference types to set column nullability. `public DbSet<Invoice> Invoices => Set<Invoice>();` avoids `= null!`. Keep configuration in `IEntityTypeConfiguration<T>` classes, applied with `modelBuilder.ApplyConfigurationsFromAssembly(...)`, if the project does.

## LLM anti-patterns

- **N+1:**
  - a `foreach` over entities touching a navigation (`invoice.Customer.Name`) with lazy loading on;
  - a query per row inside a loop;
  - `UseLazyLoadingProxies()` added to "fix" a null navigation.
  Load with `Include` or a projection instead.
- **Tracking by default for reads:** list endpoints that load full entity graphs with tracking and then map in memory. Also `ToList()` before `Where`/`Select` (client-side filtering), and `Count() > 0` instead of `AnyAsync`.
- **Lifetime bugs:**
  - a `DbContext` in a singleton, a static field or a `BackgroundService` constructor;
  - one context shared across `Parallel.ForEach` or `Task.WhenAll`;
  - `new AppDbContext()` with a hard-coded connection string in `OnConfiguring`.
- **Generic repository over EF:** `IRepository<T>` with `GetAll()`, `GetById()`, `Add()`, `Save()`, plus a `UnitOfWork` wrapping `SaveChanges`. `DbContext` already is a unit of work and `DbSet<T>` a repository. The wrapper hides `Include`, projections, `AsNoTracking` and cancellation, and usually returns `IEnumerable<T>`, which runs the query too early.
- **SQL injection:** `FromSqlRaw($"... {input}")` or `ExecuteSqlRaw("... " + input)`. Analyzer `EF1002` flags interpolation into the `*Raw` methods, and concatenation from 10.
- **Schema shortcuts:**
  - `Database.EnsureCreated()` in app startup (it bypasses migrations, and a later `Migrate()` fails on the schema it created);
  - `Database.Migrate()` on every replica's start without a decision to accept it;
  - editing an applied migration instead of adding a new one;
  - suppressing `PendingModelChangesWarning` (9+) rather than adding the missing migration;
  - `dotnet ef database update --add` (11) anywhere but a local database.
- **`SaveChanges()` inside a loop,** or sync `ToList()`/`SaveChanges()` in async code. Also forgetting `ct` on `ToListAsync`/`SaveChangesAsync`.
- **Returning `IQueryable<T>` from a repository or service,** so callers compose queries after the context is disposed.

## When not to

- If the project already has repositories (e.g. per-aggregate interfaces in a clean-architecture layout), follow them: add methods that return materialised results or DTOs, not `IQueryable`. Don't rip them out as a drive-by.
- Tracking queries are right when the same unit of work modifies the entities. `AsNoTracking` there makes `SaveChanges` do nothing.
- Runtime `MigrateAsync()` at startup is acceptable for single-instance apps, demos and tests (9+ takes a database lock). Record the decision in the project profile. `EnsureCreated` is fine for throwaway test databases and SQLite in-memory tests.
- Dapper alongside EF is fine for heavy read queries if the project already uses it. Same layering rule, same parameterisation rule.

## Checks

**Layering:** the csharp pack's ArchUnitNET rule already forbids `Microsoft.EntityFrameworkCore`, every `DbContext` subclass (by type, whatever its name), `*Repository` types (generic ones included) and the project's `Data`/`Persistence`/`Repositories` namespaces (entities included) in transport. Don't add a second rule.

**Pending model changes, plain** (EF 8+). Fails when the model has changed but no migration was added. It needs the `dotnet-ef` local tool (`dotnet new tool-manifest && dotnet tool install dotnet-ef`, then commit `dotnet-tools.json`). The startup project needs `Microsoft.EntityFrameworkCore.Design`.

```json
{ "name": "ef-pending-model-changes", "cmd": ["dotnet", "ef", "migrations", "has-pending-model-changes", "--project", "src/MyApp.Api"] }
```

- Exits 0 with "No changes have been made to the model since the last migration." Otherwise it exits 1 with "Changes have been made to the model since the last migration. Add a new migration."
- Add `--startup-project src/MyApp.Api` when the `DbContext` lives in another project (`--project src/MyApp.Infrastructure`). CI runs `dotnet tool restore` first.
- It builds the project and compares the model with the snapshot; it doesn't open a database connection, unless the provider configuration itself connects (e.g. Pomelo's `ServerVersion.AutoDetect(connectionString)`).

**Raw-SQL injection:** `EF1002` comes with the EF Core package and lands in the csharp pack's Roslyn SARIF ratchet. Fix new hits with `FromSql`/`ExecuteSql`. Suppress one only with a comment naming the trusted fragment.
