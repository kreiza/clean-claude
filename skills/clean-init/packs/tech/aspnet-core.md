---
id: aspnet-core
layer: technology
kind: framework
versions: ">=8 <12"
upstream: endoflife:dotnet
checked: 2026-12-20
extends: [csharp]
applies: ["**/*.cs"]
summary: Thin controllers and endpoint handlers, safe DI lifetimes, ProblemDetails errors, the options pattern and IHttpClientFactory for ASP.NET Core 8–11
detect:
  files: ["**/*.csproj"]
  contains: [Microsoft.NET.Sdk.Web]
---
## Idioms

- **Follow the project's endpoint style.** If it has `Controllers/` with `[ApiController]` classes, add controllers. If it has `app.MapGet`/`MapGroup`, add minimal-API endpoints. Don't mix the two in one API, and don't migrate as a drive-by.
- **Minimal APIs: one `*Endpoints` class per resource**, with route groups and method-group handlers. `Program.cs` only wires things up (`app.MapInvoices();`). Handlers return `TypedResults` with a `Results<...>` union, so OpenAPI metadata comes for free and the compiler checks every branch:

  ```csharp
  public static class InvoiceEndpoints
  {
      public static RouteGroupBuilder MapInvoices(this IEndpointRouteBuilder app)
      {
          var group = app.MapGroup("/invoices").WithTags("Invoices");
          group.MapGet("/{id:int}", Get);
          return group;
      }

      static async Task<Results<Ok<InvoiceDto>, NotFound>> Get(int id, IInvoiceService invoices, CancellationToken ct) =>
          await invoices.GetAsync(id, ct) is { } dto ? TypedResults.Ok(dto) : TypedResults.NotFound();
  }
  ```

- **Controllers stay thin:** `[ApiController]` (automatic 400 `ValidationProblemDetails` and binding-source inference), one service call per action, and `ActionResult<T>` returns. Use constructor injection, or `[FromServices]` on an action that needs a dependency no other action uses.
- **Validation:**
  - Controllers validate DataAnnotations automatically.
  - Minimal APIs validate from .NET 10 once `builder.Services.AddValidation();` is called. It returns a 400 `ValidationProblemDetails` for invalid `[Required]`/`[Range]`/`[StringLength]` members of parameters and records.
  - .NET 11 adds async validators (`AsyncValidationAttribute`, `IAsyncValidatableObject`).
  - On .NET 8–9 minimal APIs, use the project's existing filter or FluentValidation.
- **Errors as RFC 9457 `ProblemDetails`, mapped once.** Call `builder.Services.AddProblemDetails();` and `app.UseExceptionHandler();` (plus `app.UseStatusCodePages();` for empty 4xx responses). Map domain exceptions in one `IExceptionHandler` (.NET 8+), registered with `builder.Services.AddExceptionHandler<DomainExceptionHandler>();`. For expected outcomes, handlers return `TypedResults.Problem(...)` or `TypedResults.ValidationProblem(...)`. Services throw domain exceptions, never HTTP results.
- **DI lifetimes:**
  - A singleton must not capture a scoped service: a `DbContext`, a repository, `IOptionsSnapshot<T>`, or anything that takes them.
  - Singletons and `BackgroundService`s that need scoped work inject `IServiceScopeFactory` and call `await using var scope = scopeFactory.CreateAsyncScope();` for each unit of work, or use `IDbContextFactory<T>` (see the ef-core pack).
  - Middleware takes scoped services as `InvokeAsync` parameters, not constructor parameters.
  - `WebApplication.CreateBuilder` validates scopes and the service graph **only in Development**. In Production a captive dependency starts fine and then shares one instance across requests.
- **Options pattern for settings:**

  ```csharp
  builder.Services.AddOptions<BillingOptions>()
      .BindConfiguration(BillingOptions.Section)
      .ValidateDataAnnotations()
      .ValidateOnStart();
  public sealed class BillingOptions { public const string Section = "Billing"; [Required] public required Uri GatewayUrl { get; init; } [Range(1, 60)] public int TimeoutSeconds { get; init; } = 10; }
  ```

  Inject `IOptions<T>` (a singleton that never reloads), `IOptionsSnapshot<T>` (scoped, re-read per request) or `IOptionsMonitor<T>` (singleton-safe, live). Secrets come from user-secrets locally and environment variables or a vault in deployment, never `appsettings.json`.
- **Outbound HTTP through `IHttpClientFactory`:** a typed client, `builder.Services.AddHttpClient<GatewayClient>(c => c.BaseAddress = ...)`, takes `HttpClient` in its constructor. Add `Microsoft.Extensions.Http.Resilience`'s `.AddStandardResilienceHandler()` for retries, timeouts and a circuit breaker if the project has it. Typed clients are transient and short-lived. A singleton injects `IHttpClientFactory` and calls `CreateClient` for each use, or uses a long-lived client whose `SocketsHttpHandler` sets `PooledConnectionLifetime`.
- **OpenAPI:** templates from .NET 9 use `builder.Services.AddOpenApi()` + `app.MapOpenApi()`, not Swashbuckle. .NET 11 defaults to OpenAPI 3.2; pin `OpenApiVersion = OpenApiSpecVersion.OpenApi3_1` if clients need it. Keep Swashbuckle or NSwag where the project already uses them.

## LLM anti-patterns

- **Fat transport:**
  - a controller action or `MapPost` lambda that queries the `DbContext`, applies business rules and sends email inline;
  - 200-line `Program.cs` files full of handler lambdas.
- **Entities over the wire:** returning EF entities (lazy-load surprises, cycles, overposting) or binding a request body straight into an entity.
- **Captive dependencies:**
  - `AddSingleton<PriceCache>()` whose constructor takes a repository or `AppDbContext`;
  - a `BackgroundService` that injects `AppDbContext` directly;
  - `IOptionsSnapshot<T>` in a singleton;
  - `services.BuildServiceProvider()` inside registration code (ASP0000), which builds a second container.
- **Errors by hand:**
  - `try { ... } catch (Exception ex) { return StatusCode(500, ex.Message); }` in every action, which leaks internals;
  - `BadRequest("string")` bodies instead of `ProblemDetails`;
  - services returning `IActionResult` or `IResult`.
- **Configuration by string:** `config["Billing:Url"]` or `Environment.GetEnvironmentVariable` sprinkled through services, `GetValue<int>` with no validation, and options classes without `ValidateOnStart`, so a typo surfaces as a null at request time.
- **`new HttpClient()` per request** (socket exhaustion) or one `static HttpClient` without `PooledConnectionLifetime` (stale DNS). Also a typed client injected into a singleton.
- **Outdated hosting code:** a new `Startup` class with `ConfigureServices`/`Configure` on .NET 6+, `IWebHostBuilder`/`CreateHostBuilder` boilerplate, `services.AddMvc()` for an API, and `AddSwaggerGen` added to a project already on `Microsoft.AspNetCore.OpenApi`.
- **`IHttpContextAccessor` injected into services** to read the user or headers. Pass the values in from the endpoint.

## When not to

- Small internal APIs may keep handlers as lambdas in `Program.cs`, as long as each lambda only calls a service.
- Thin CRUD endpoints that call a repository directly (backend-service "Relax"): record each one in the project profile (`.clean-claude/`). Accept exactly that type by adding its full name to the store's `Violations` in the same PR (see the csharp pack), and review the store diff. Don't loosen the rule for it.
- If clients already depend on an error envelope, keep it in the exception handler instead of switching to `ProblemDetails`.
- `IOptions<T>` is fine everywhere when the settings never reload. Reading a single value straight from `IConfiguration` in `Program.cs` during wiring is fine too.
- Long-lived `HttpClient` with `SocketsHttpHandler { PooledConnectionLifetime = ... }` is the documented alternative to the factory, and the right choice when the app needs cookies.

## Checks

**Layering:** the csharp pack's ArchUnitNET rule already treats `*Controller`/`*Endpoints` types and `Controllers`/`Endpoints` namespaces as transport. Don't add a second rule.

**Service-graph smoke test, plain** (`dotnet test`, in the csharp pack's single `archunit` entry). `WebApplicationFactory` runs the app in Development, so building its services runs scope and graph validation and fails on a captive dependency.

```csharp
// tests/MyApp.ArchTests (package Microsoft.AspNetCore.Mvc.Testing)
public class StartupTests
{
    [Fact]
    public void Service_graph_builds()
    {
        using var factory = new WebApplicationFactory<Program>();
        _ = factory.Services; // throws "Cannot consume scoped service ... from singleton ..."
    }
}
```

```json
{ "name": "archunit", "cmd": ["dotnet", "test", "--project", "tests/MyApp.ArchTests"] }
```

- This is the csharp pack's entry: keep `StartupTests` in the arch-test project so the one `dotnet test --project` run covers both.
- On .NET 10+ the Web SDK makes the top-level `Program` class public for tests. On .NET 8–9, add `public partial class Program;` at the end of `Program.cs`.
- Replace infrastructure the host can't reach in tests (database, broker) with `WithWebHostBuilder(b => b.ConfigureServices(...))`. Graph validation still runs.
- Validation only sees constructor-injected registrations. A factory lambda (`sp => new Cache(sp.GetRequiredService<AppDbContext>())`) hides the dependency from it.

**ASP.NET Core analyzers** (`ASP0000` and the rest of the `ASP` series) ship with the Web SDK and land in the csharp pack's Roslyn SARIF ratchet. No extra entry is needed.
