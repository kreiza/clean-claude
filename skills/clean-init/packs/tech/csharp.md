---
id: csharp
layer: technology
kind: language
versions: ">=8 <12"
upstream: endoflife:dotnet
checked: 2026-12-20
applies: ["**/*.cs"]
summary: Nullable reference types, async all the way, disposal, records for DTOs and primary constructors for current C#/.NET, with an ArchUnitNET layering test and Roslyn analyzers in SARIF
detect:
  files: ["**/*.csproj", "**/*.sln", "**/*.slnx"]
---
## Idioms

- **Write to the project's language version.** Read `TargetFramework` (and `LangVersion`, if set) in the `.csproj` or `Directory.Build.props` first. Each TFM sets a default C# version; don't raise `LangVersion` beyond it:

  | TFM | C# | Final features worth using |
  |---|---|---|
  | net8.0 | 12 | primary constructors on classes, collection expressions (`[]`, `[..a, ..b]`), `required` members (11) |
  | net9.0 | 13 | `params` collections, `System.Threading.Lock` |
  | net10.0 (LTS) | 14 | `field` in property accessors, extension members (`extension(T x) { ... }` blocks), `x?.Prop = v` |
  | net11.0 | 15 | `union` types, `closed` class hierarchies (exhaustive `switch` with no default arm), `with(...)` in collection expressions, labeled `break`/`continue` |

  Only the memory-safety rules in C# 15 need `<LangVersion>preview</LangVersion>`; keep preview out unless the build already sets it. .NET 8 and 9 left support in November 2026, so new code targets net10.0 or net11.0.
- **Nullable reference types are on** (`<Nullable>enable</Nullable>`, the template default). `string?` means "may be null", and the compiler holds you to it. Check arguments with `ArgumentNullException.ThrowIfNull(x)` and `ArgumentException.ThrowIfNullOrEmpty(s)`. Non-null DTO properties are `required` (or positional record parameters), not `= null!`.
- **Async all the way down.** I/O methods return `Task`/`Task<T>` (`ValueTask` only on measured hot paths), take a `CancellationToken ct` as the last parameter and pass it to every call that accepts one. Await each `ValueTask` exactly once. `ConfigureAwait(false)` belongs in libraries, not in ASP.NET Core app code, which has no `SynchronizationContext`.
- **Disposal:** `using var x = ...;` or `await using` for anything you create that is `IDisposable`/`IAsyncDisposable`. Never dispose what DI injected; the container owns it. Implement the full `Dispose(bool)` pattern plus a finalizer only for unmanaged handles. Otherwise, a `sealed` class with a plain `Dispose()` is enough.
- **Records for data:** request/response DTOs, messages, value objects. `public sealed record CreateInvoice(string CustomerId, decimal Amount);` gives value equality, `with` copies and deconstruction. Use a `readonly record struct` for small, hot value types. Records aren't EF entities (see the ef-core pack).
- **Primary constructors (C# 12) for DI services:** `public sealed class BillingService(IInvoiceRepository invoices, TimeProvider clock)`.
  - The parameters are captured, not `readonly` fields. Nothing stops `invoices = null;` in a method. If that matters, assign them once: `private readonly IInvoiceRepository _invoices = invoices;`.
  - Then never use the parameter itself again. That stores it twice (warning CS9124).
  - CS9113 flags a parameter that is never read; delete it rather than suppress the warning.
- **Closed sets of cases:** on C# 15, a `union` or a `closed` record hierarchy, with a `switch` expression that has no `_` arm, so a new case breaks the build. Before 15, use records with a private-constructor base and accept the default arm.
- **Time and randomness are dependencies.** Inject `TimeProvider` (.NET 8+) and call `GetUtcNow()`. Tests use `FakeTimeProvider`. Use `DateTimeOffset` or UTC `DateTime` for timestamps, `DateOnly` for calendar dates, and `decimal` for money.
- **Exceptions:** rethrow with `throw;` (`throw ex;` resets the stack), wrap with the inner exception, and catch specific types where you can act.

## LLM anti-patterns

- **Sync over async:** `.Result`, `.Wait()` or `.GetAwaiter().GetResult()` on a `Task` in request or library code. In ASP.NET Core it starves the thread pool under load; with a `SynchronizationContext` (WPF, WinForms, old ASP.NET) it deadlocks. `Task.Run(() => SyncIo())` in a request handler to "make it async" is the same waste.
- **`async void`** anywhere except UI event handlers. Exceptions escape to the process and callers can't await it. Return `Task`. A fire-and-forget `_ = DoAsync();` in a web app needs a hosted service or a queue instead.
- **Dropped `CancellationToken`:** accepting `ct` and then calling `SaveChangesAsync()`, `GetAsync(url)` or `Task.Delay(ms)` without it (CA2016).
- **Nullable warnings silenced instead of fixed:**
  - `!` sprinkled to quiet the compiler;
  - `#nullable disable` at the top of a file;
  - `= null!` on every DTO property instead of `required`;
  - `if (x == null) throw new ArgumentNullException("x")` with the name as a string.
- **`IDisposable` mistakes:**
  - `new HttpClient()` per call (see the aspnet-core pack);
  - a `Stream`, `SqlConnection` or `CancellationTokenSource` created without `using`;
  - `Dispose()` on an injected service;
  - a finalizer on a class that holds only managed objects.
- **Hand-written DTO classes** with `{ get; set; }` on everything, plus `Equals`/`GetHashCode` overrides, where a record would do. Also mutable DTOs shared between request and domain code.
- **Primary-constructor misuse:** capturing a parameter *and* copying it to a field (CS9124), or using primary constructors on types with validation-heavy or overloaded construction.
- **Pre-C# 12 noise on new TFMs:** `new List<string>()` and `Array.Empty<T>()` where `[]` fits, block-scoped namespaces in a file-scoped codebase, `DateTime.Now`, `Newtonsoft.Json` added to a project that uses `System.Text.Json`.
- **Comparing culture-sensitive lowercased strings:** `a.ToLower() == b.ToLower()`. Use `string.Equals(a, b, StringComparison.OrdinalIgnoreCase)`.

## When not to

- Use older idioms on older TFMs. A net8.0 project has no `field` keyword, extension blocks or unions. Multi-targeted libraries (`netstandard2.0;net8.0`) write to the lowest target.
- `ConfigureAwait(false)` is right in reusable libraries. `.GetAwaiter().GetResult()` is acceptable in `Main` of a tool with no async entry point, or in a test helper that can't be async.
- Keep a class with an explicit constructor when it validates arguments, has several constructors or needs `readonly` fields; primary constructors save nothing there.
- `!` is fine after a check the compiler can't see (for example after `TryGetValue` on a custom API without `[NotNullWhen]`). Add the attribute when you own the API.
- Libraries, CLIs and workers with no transport layer skip the layering test.

## Checks

**ArchUnitNET layering test, plain** (`dotnet test`), **native baseline**: `FreezingArchRule` stores existing violations in `ArchUnitNET/Storage/FrozenRules.json` in the test project (commit it). Later runs fail only on new ones, and fixed ones drop out of the store. This is the only layering rule for .NET. The aspnet-core and ef-core packs add nothing to it: their transport and persistence types are already in the lists below.

```csharp
// tests/MyApp.ArchTests: packages TngTech.ArchUnitNET.xUnitV3, xunit.v3; reference the app projects
using ArchUnitNET.Domain; using ArchUnitNET.Fluent; using ArchUnitNET.Fluent.Freeze;
using ArchUnitNET.Loader; using ArchUnitNET.xUnitV3; using Xunit;
using static ArchUnitNET.Fluent.ArchRuleDefinition;

public class ArchitectureTests
{
    static readonly Architecture Architecture = new ArchLoader().LoadAssemblies(typeof(Program).Assembly).Build();

    static readonly IObjectProvider<IType> Transport = Types().That()
        .HaveNameEndingWith("Controller").Or().HaveNameEndingWith("Endpoints")
        .Or().ResideInNamespaceMatching(@"\.(Controllers|Endpoints)(\.|$)")
        .As("transport");

    static readonly IObjectProvider<IType> Persistence = Types(includeReferenced: true).That()
        .ResideInNamespaceOrBelow("Microsoft.EntityFrameworkCore").Or().ResideInNamespaceOrBelow("Dapper")
        .Or().ResideInNamespaceOrBelow("Npgsql").Or().ResideInNamespaceOrBelow("Microsoft.Data.SqlClient")
        .Or().ResideInNamespaceOrBelow("Microsoft.Data.Sqlite").Or().ResideInNamespaceOrBelow("MySqlConnector")
        .Or().ResideInNamespaceOrBelow("Oracle.ManagedDataAccess").Or().ResideInNamespaceOrBelow("MongoDB.Driver")
        .Or().ResideInNamespaceOrBelow("System.Data") // add your driver's root namespace here
        .Or().ResideInNamespaceMatching(@"\.(Data|Persistence|Repositories)(\.|$)")
        .Or().HaveNameMatching(@"(DbContext|Repository)(`\d+)?$")
        .Or().AreAssignableTo(Types(true).That().HaveFullName("Microsoft.EntityFrameworkCore.DbContext"))
        .As("persistence");

    const string Store = "../../../ArchUnitNET/Storage/FrozenRules.json"; // test project dir, from bin/<config>/<tfm>/

    [Fact]
    public void Transport_does_not_touch_persistence()
    {
        Assert.True(File.Exists(Store) || Environment.GetEnvironmentVariable("ARCHUNIT_FREEZE") == "1",
            "missing ArchUnitNET store: create it once with ARCHUNIT_FREEZE=1 dotnet test, then commit it");
        FreezingArchRule.Freeze(Types().That().Are(Transport).Should().NotDependOnAny(Persistence)
            .Because("transport calls services; only repositories touch persistence"), Store).Check(Architecture);
    }
}
```

```json
{ "name": "archunit", "cmd": ["dotnet", "test", "--project", "tests/MyApp.ArchTests"] }
```

- `tests/MyApp.ArchTests` is a placeholder: point `--project` at your arch-test project (the MTP form of `dotnet test`).
- `Types(includeReferenced: true)` is required: without it, NuGet types (`DbUpdateConcurrencyException`, `Dapper.SqlMapper`, `NpgsqlDataSource`, `SqlConnection`) are not in the architecture, and depending on them passes silently. List every app assembly in `LoadAssemblies`.
- Namespace matching: `ResideInNamespace` is exact, `ResideInNamespaceOrBelow` respects segment boundaries, and `ResideInNamespaceMatching` is an **unanchored regex**. `"MyApp.Data"` there also matches `MyApp.DataContracts`, which flags every controller returning a DTO. Keep the `\.(...)(\.|$)` form.
- Names: ArchUnitNET names keep the generic arity (``IRepository`1``), so `HaveNameMatching` allows an optional `` `N `` suffix; a plain `HaveNameEndingWith("Repository")` misses every generic repository. The name match also hits a domain type ending in `Repository` (e.g. `GitRepository`): rename it or narrow the pattern. `AreAssignableTo(... DbContext)` catches contexts with any name in any namespace (`BillingContext` in `MyApp.Infrastructure`); other repositories outside the persistence namespaces are caught only by their name.
- `System.Data` is there because Dapper extends `IDbConnection`; the accepted false positive is a controller that builds a `DataTable` (e.g. for an export). Move that into a service.
- The `Data|Persistence|Repositories` namespaces include EF entities, so returning an entity from a controller fails too. Rename the regex to your project's persistence namespaces (`Infrastructure` is often mixed, so list its sub-namespaces instead).
- Minimal-API handlers count as transport only inside `*Endpoints` classes or `Endpoints` namespaces. A lambda in `Program.cs` is attributed to `Program`, the composition root, which must reference the `DbContext`, so keep `Program.cs` to wiring.
- **Freeze semantics (ArchUnitNET 0.13):**
  - The store keys a rule by its description; the `.As(...)` names keep it stable when you edit the lists. Without a store, a freezing rule silently accepts everything, which the `Assert` guards against.
  - Violations are recorded per type, so a frozen controller may gain more persistence dependencies without failing. Review it.
  - To accept exactly one type, add its full name to the rule's `Violations` array in the store, in the same PR, so the reviewer sees the one added name. To re-accept everything current, re-freeze on an otherwise clean tree: delete the store and run `ARCHUNIT_FREEZE=1 dotnet test`. Either way, review the store diff before committing.
- xunit.v3 on the .NET 10+ SDK runs on Microsoft.Testing.Platform. `dotnet test` needs `{ "test": { "runner": "Microsoft.Testing.Platform" } }` in `global.json`, and the test project needs `<OutputType>Exe</OutputType>`.

**Roslyn analyzers, ratchet** (`format: "sarif"`, `report` file). Compiler warnings (nullable `CS86xx`, `CS9113`, `CS9124`), the SDK's `CA` rules, ASP.NET Core `ASP` rules, EF Core `EF1002` and any analyzer package all go into the compiler's error log. `Microsoft.VisualStudio.Threading.Analyzers` adds the async rules (`VSTHRD100` async void, `VSTHRD002` sync blocking, `VSTHRD103` sync call in an async method).

```xml
<!-- Directory.Build.props -->
<Project>
  <PropertyGroup>
    <Nullable>enable</Nullable>
    <AnalysisLevel>latest-recommended</AnalysisLevel>
  </PropertyGroup>
  <PropertyGroup Condition="'$(CleanClaudeSarif)' == 'true'">
    <ErrorLog>$(MSBuildThisFileDirectory).clean-claude/.tmp/$(MSBuildProjectName).sarif,version=2.1</ErrorLog>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Microsoft.VisualStudio.Threading.Analyzers" Version="18.13.4" PrivateAssets="all" />
  </ItemGroup>
</Project>
```

```json
{ "name": "roslyn-api", "cmd": ["dotnet", "build", "src/MyApp.Api/MyApp.Api.csproj", "--no-incremental", "-p:CleanClaudeSarif=true"], "baseline": ".clean-claude/baselines/roslyn-api.json", "format": "sarif", "report": ".clean-claude/.tmp/MyApp.Api.sarif" }
```

- Set `ErrorLog` in `Directory.Build.props`, not as `-p:ErrorLog=...`: a relative path resolves against each project's directory, MSBuild splits `-p:` values at commas (so `,version=2.1` is lost unless escaped as `%2C`), and every project would overwrite one file.
- Without `version=2.1` the compiler writes SARIF 1.0, whose locations the ratchet can't read. With it, URIs are absolute `file://` paths, which the ratchet makes repo-relative.
- Add one entry per production project (`roslyn-<project>`), each with its own `report`. `--no-incremental` is required: an up-to-date build skips the compiler, writes no log, and the ratchet then fails with "no report written".
- Tune severities in `.editorconfig` (`dotnet_diagnostic.CA2016.severity = warning`). Set the threading package's `JoinableTaskFactory` rules to `none` in apps that don't use it, and set `VSTHRD200` (the `Async` suffix) to match the project's naming.
