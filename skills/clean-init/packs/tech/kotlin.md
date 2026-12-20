---
id: kotlin
layer: technology
kind: language
versions: ">=2.0 <3"
upstream: endoflife:kotlin
checked: 2026-12-20
applies: ["**/*.kt", "**/*.kts"]
summary: Null safety without !!, structured coroutines, restrained scope functions and detekt for Kotlin on the JVM
detect:
  files: [pom.xml, build.gradle, build.gradle.kts, "**/pom.xml", "**/build.gradle", "**/build.gradle.kts"]
  contains: ["kotlin(", "org.jetbrains.kotlin", "kotlin-maven-plugin"]
---
## Idioms

- **Types carry absence.** Declare `T?` where a value can be missing and handle it with `?.`, `?:` or `if (x != null)` (smart cast). At trust boundaries, fail with a message: `requireNotNull(body.customerId) { "customerId is required" }` for arguments, `checkNotNull` for state.
- **Platform types** (`String!` from Java) get an explicit Kotlin type at the boundary: `val name: String? = javaApi.name()`. Spring Framework 7 / Boot 4 APIs carry JSpecify nullability, so Kotlin sees them as nullable or non-null, and a Boot 4 upgrade can surface new compile errors. Fix the types instead of adding `!!`.
- **Initialisation:** constructor parameters first, `by lazy` for costly derived values. Keep `lateinit var` for values a framework sets after construction (test fixtures in `@BeforeEach`, `@Autowired` in test classes).
- **`val` and read-only collection types** (`List`, `Map`) in signatures. A `List` is a read-only view, not an immutable one, so copy with `toList()` when keeping a caller's collection.
- **`data class` for values and DTOs; `sealed interface` + `when` for closed sets.** A `when` used as an expression over a sealed type has no `else`, so a new case fails compilation. `@JvmInline value class InvoiceId(val value: Long)` for typed ids.
- **Structured concurrency:**
  - `suspend` functions run sequentially by default. Use `coroutineScope { async { a() }; async { b() } }` for parallel work inside one call.
  - Long-lived work uses a `CoroutineScope` owned by a component and cancelled with it.
  - Blocking calls inside `suspend` go through `withContext(Dispatchers.IO)`. Inject the dispatcher (constructor parameter with a default) so tests can replace it.
- **`CancellationException` must propagate.** `runCatching { ... }` and `catch (e: Exception)` inside a coroutine also catch cancellation; rethrow it (`catch (e: CancellationException) { throw e }`) or catch the specific exception types instead.
- **Scope functions, one per expression:** `apply` to configure a new object, `also` for a side step (logging), `let` to transform a nullable value, `run`/`with` to compute from one receiver. The Kotlin docs themselves advise against nesting them. When `it`/`this` gets ambiguous, use a named local and an `if`.
- **Build config:** `kotlin { jvmToolchain(N) }` and `compilerOptions { }`. The `kotlinOptions { }` block has warned since 2.0 and is an error since 2.2. Kotlin 2.5 drops `-language-version` 2.0/2.1 and reports an error when the compiler runs on a JDK below 17.
- **Annotations on primary-constructor properties** (Bean Validation and others that allow `PARAMETER`):
  - Since Kotlin 2.4, `@NotBlank val name: String` targets both the parameter and the field.
  - On 2.0–2.3 it lands on the parameter only, so validation silently does nothing. Write `@field:NotBlank` there.

## LLM anti-patterns

- **`!!` to make the compiler stop complaining:** `repo.findById(id)!!`, `request.body!!.items!!`, or `map[key]!!`. Handle the null, use `?: throw InvoiceNotFound(id)`, or fix the type upstream.
- **`lateinit var` for state that is optionally set,** read before it's set (`UninitializedPropertyAccessException`), or reassigned later. Make it nullable, or pass it to the constructor. `lateinit` also can't hold primitives.
- **`GlobalScope.launch` / `CoroutineScope(Dispatchers.IO).launch`** in request or service code: nothing cancels or awaits it, and its exceptions go nowhere. `GlobalScope` is `@DelicateCoroutinesApi` for that reason. Use `coroutineScope`, or a scope the component owns.
- **Blocking inside `suspend`:**
  - `Thread.sleep` (use `delay`);
  - JDBC, `RestClient`/`RestTemplate` or file I/O on the caller's dispatcher;
  - `runBlocking` inside a `suspend` function or on a request thread. `runBlocking` belongs in `main` and tests.
- **Marking functions `suspend` that never suspend,** or making a whole codebase `suspend` when the stack below is blocking JDBC.
- **Scope-function chains:** `x?.let { a -> a.also { ... }.run { ... } }`. Also `value?.let { use(it) } ?: run { fallback() }` used as if/else. That also runs the fallback when `use(it)` returns `null`. Write `if (value != null) use(value) else fallback()`.
- **`runCatching` as general error handling.** A `Result` that is never inspected hides failures (and cancellation). Let exceptions propagate to the edge handler.
- **Java-in-Kotlin:** getters and setters written by hand, `companion object` holding all the functions (use top-level functions), `Optional<T>` instead of `T?`, `Collections.unmodifiableList` instead of `List`.
- Extension functions on `Any`, `String` or `Map<String, Any>` that hold business rules.

## When not to

- `!!` is acceptable in tests, and directly after a check the compiler can't see across (e.g. a framework guarantees non-null). Leave a short comment there.
- `lateinit` is right for test fixtures and framework-injected test fields.
- Don't introduce coroutines into a blocking Spring MVC + JDBC service to look modern. They pay off with async clients (WebClient, R2DBC, Ktor client) or real fan-out.
- `data class` is wrong for JPA entities (see the jpa-hibernate pack) and for classes whose identity isn't their content.
- Follow the project's existing scope-function and formatting conventions (ktlint or the IntelliJ style) over this pack.

## Checks

**detekt, ratchet** (`format: "sarif"`, `report` file). The rules that matter here (`UnsafeCallOnNullableType` for `!!`, `NestedScopeFunctions`, `SleepInsteadOfDelay`, `RedundantSuspendModifier`, `SuspendFunSwallowedCancellation`) need type resolution. They only run in the `detektMain`/`detektTest` tasks, not plain `detekt`. Config overrides on top of the defaults:

```yaml
# config/detekt/detekt.yml (detekt 2.x names; with buildUponDefaultConfig)
potential-bugs:
  LateinitUsage:          # default excludes cover test source sets
    active: true
  CastNullableToNonNullableType:
    active: true
coroutines:
  GlobalCoroutineUsage:
    active: true
  SuspendFunSwallowedCancellation:
    active: true
standard-library:
  NestedScopeFunctions:   # allowedDepth: 1
    active: true
```

```kotlin
// build.gradle.kts
plugins { id("dev.detekt") version "2.0.0-alpha.8" }
detekt {
    buildUponDefaultConfig = true
    config.setFrom("config/detekt/detekt.yml")
    basePath.set(rootDir)  // URIs relative to the repo root
}
tasks.named<dev.detekt.gradle.Detekt>("detektMain") {
    reports {
        sarif.required.set(true)
        sarif.outputLocation.set(rootProject.file(".clean-claude/.tmp/detekt.sarif"))
    }
}
```

```json
{ "name": "detekt", "cmd": ["./gradlew", "detektMain"], "baseline": ".clean-claude/baselines/detekt.json", "format": "sarif", "report": ".clean-claude/.tmp/detekt.sarif" }
```

- **Which detekt:**
  - 1.23.8 (plugin `io.gitlab.arturbosch.detekt`) is the last stable release. It is built on Kotlin 2.0.21 and tested up to JDK 21. Its Gradle task crashed on a Temurin 25.0.5.1 JDK (`IllegalArgumentException: 25.0.5.1`).
  - The 2.0 line (plugin `dev.detekt`, alpha.8 built on Kotlin 2.5.0) works with current toolchains. It is a **prerelease**: rule names, config keys and DSL can change between alphas, so pin the exact version and regenerate the default config (`detektGenerateConfig`) when bumping it.
  - Spring Boot 4 requires Kotlin ≥ 2.2. That rules out 1.23.8 (built on Kotlin 2.0.21) for Boot 4 projects, so they need the 2.0 line.
  - Pick by detekt's compatibility table. On 1.23 the task class is `io.gitlab.arturbosch.detekt.Detekt`, `basePath = rootDir.absolutePath`, and `NestedScopeFunctions` sits under `complexity` with `threshold`.
- detekt writes `uri` relative to `basePath` with `uriBaseId: "%SRCROOT%"`. The ratchet ignores `uriBaseId`, so keep `basePath` at the repo root. In multi-module builds, give each module its own report path and checks entry.
- The task fails the build when it finds issues; the ratchet still reads the report.
- **Native baseline alternative** (plain check): `./gradlew detektBaselineMain` writes `detekt-baseline-main.xml`, which `detektMain` then applies. Use it instead of the ratchet, not with it: `["./gradlew", "detektMain"]` with no `baseline` key.
- **Layering:** ArchUnit reads bytecode, so the java pack's test works for Kotlin classes too. Write it in Kotlin as `@ArchTest val rule = FreezingArchRule.freeze(...)` (see the spring-boot pack). It runs through the java pack's single `archunit` checks entry (`["./gradlew", "test"]` or `["./mvnw", "-q", "test"]`).
