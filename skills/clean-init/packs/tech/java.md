---
id: java
layer: technology
kind: language
versions: ">=17"
upstream: endoflife:eclipse-temurin
checked: 2026-12-20
applies: ["**/*.java"]
summary: Records, Optional only as a return type, exceptions that keep their cause and current-LTS idioms for Java, with ArchUnit layering and PMD checks
detect:
  files: [pom.xml, build.gradle, build.gradle.kts, "**/pom.xml", "**/build.gradle", "**/build.gradle.kts"]
---
## Idioms

- **Write to the project's release level.** Read `maven.compiler.release` or the Gradle toolchain (`JavaLanguageVersion.of(N)`) first, and use no feature above it:

  | Release | Final features worth using |
  |---|---|
  | 17 | records, sealed classes, `instanceof` patterns, switch expressions, text blocks |
  | 21 | pattern matching for `switch`, record patterns, virtual threads, `SequencedCollection` (`getFirst()`, `getLast()`, `reversed()`) |
  | 22 | unnamed variables and patterns (`_`) |
  | 24 | stream gatherers; `synchronized` no longer pins virtual threads |
  | 25 (LTS) | flexible constructor bodies (validate before `super(...)`), module import declarations, compact source files, scoped values |

  Structured concurrency, primitive patterns and lazy constants are still previews in 27. They need `--enable-preview`, so keep them out unless the build already enables it.
- **Records for data:** DTOs, commands, query results, value objects, config properties. The compact constructor validates and copies (`items = List.copyOf(items);`). Records are only shallowly immutable.
- **Closed hierarchies:** a `sealed interface` with record cases plus a `switch` that covers every case and has no `default`. Adding a case then breaks the build where it isn't handled.

  ```java
  sealed interface PaymentResult permits Paid, Declined {}
  record Paid(String txId) implements PaymentResult {}
  record Declined(String reason) implements PaymentResult {}

  String describe(PaymentResult r) {
    return switch (r) {
      case Paid(var txId) -> "paid " + txId;
      case Declined(var reason) -> "declined: " + reason;
    };
  }
  ```

- **`Optional` is a return type** for lookups that may find nothing. Callers use `map`, `orElseThrow(() -> new InvoiceNotFound(id))` or `orElse`. Fields, parameters and collection elements stay plain (nullable or required). Collections return empty, never `Optional<List<T>>`.
- **Checked exceptions:** handle them where the caller can act (retry, fallback, a user message). Otherwise wrap them once with the cause, e.g. `throw new UncheckedIOException("cannot read " + path, e)` or a domain exception taking `cause`. Use try-with-resources for everything `AutoCloseable`.
- **Streams for pipelines, loops for control flow.** `map`/`filter`/`collect` read well. Use a loop for early exit, checked exceptions in the body, several accumulators or index arithmetic. `Stream.toList()` (16+) returns an unmodifiable list; use `collect(Collectors.toCollection(ArrayList::new))` when the caller mutates it.
- **`java.time` only.** `Instant` for timestamps, `LocalDate` for calendar dates. Inject a `Clock` where tests need a fixed "now".
- **Virtual threads (21+)** for blocking I/O fan-out: `try (var exec = Executors.newVirtualThreadPerTaskExecutor()) { ... }`. Don't pool them or cache expensive objects in `ThreadLocal`. On 21–23, `synchronized` around blocking I/O pins the carrier thread; use `ReentrantLock` there.
- **Lombok only if the build already has it.** If it does, follow its existing use (`@RequiredArgsConstructor`, `@Slf4j`, `@Builder`) and still prefer records for new DTOs. Never add Lombok to a project, and never remove it as a drive-by.

## LLM anti-patterns

- **Swallowed or flattened exceptions:**
  - an empty `catch`;
  - `catch (Exception e) { log.error(...); return null; }`;
  - `e.printStackTrace()`;
  - `throw new RuntimeException(e.getMessage())`, which drops the cause and the stack.
- **`Optional` misuse:**
  - `Optional` fields or parameters;
  - `opt.isPresent() ? opt.get() : null`, or `get()` with no check;
  - `Optional.ofNullable(x).ifPresent(...)` as a null check;
  - returning `null` from a method declared to return `Optional`.
- **JavaBean boilerplate on 16+:** getters, setters, `equals`/`hashCode`/`toString` and a hand-written builder for a plain DTO. Write a record.
- **`instanceof` chains or a `default` branch** over a type set the code owns. Seal it and switch exhaustively (21+).
- **Side-effecting streams:** `stream().forEach(list::add)`, `peek` doing work, `parallelStream()` by reflex, or a five-level `flatMap`/`groupingBy` nest that a loop would say plainly.
- **`Date`, `Calendar`, `SimpleDateFormat`**, or `double` for money. Use `BigDecimal` with an explicit scale and `RoundingMode`, and compare with `compareTo` (`equals` also compares scale).
- **`FooService` + `FooServiceImpl`** for every class with one implementation. Add the interface when a second implementation or a module boundary needs it.
- **Mutable `static` state** (caches, "current user", counters) in utility classes.
- Raw types and unchecked casts (`(List) obj`) to make generics compile.

## When not to

- Use older idioms on older release levels. A Java 17 codebase has no `switch` patterns, and preview features need `--enable-preview` on every compile and run.
- Records are not JPA entities (they are final and have no no-arg constructor); see the jpa-hibernate pack. A record with ten optional components is better as a class with a builder.
- Declaring a checked exception is right when callers really handle it (a parser's `ParseException`, a retryable client error). Don't wrap it just to avoid the `throws`.
- Libraries, CLIs and batch jobs without transport and persistence packages skip the layering rule.

## Checks

**ArchUnit layering test, plain** (`mvn test` or `./gradlew test`), **native baseline**: `FreezingArchRule` records existing violations in `archunit_store/` (commit it). Later runs fail only on new ones, and fixed ones drop out of the store automatically. In Spring projects, the spring-boot pack's rule replaces this one: delete this field rather than keeping both. Its lists are a superset of these.

```java
// src/test/java/com/example/ArchitectureTest.java (test dep: com.tngtech.archunit:archunit-junit5)
@AnalyzeClasses(packages = "com.example", importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {
  static final String[] TRANSPORT = {"..web..", "..controller..", "..rest.."};
  static final String[] PERSISTENCE = {"..repository..", "..persistence..", "org.hibernate..",
      "java.sql..", "javax.sql..", "org.jooq..", "org.jdbi..", "org.mybatis..", "org.apache.ibatis..", "..mapper..",
      "org.springframework.jdbc.."};

  @ArchTest
  static final ArchRule transport_does_not_touch_persistence = FreezingArchRule.freeze(
      noClasses().that().resideInAnyPackage(TRANSPORT)
          .should().dependOnClassesThat().resideInAnyPackage(PERSISTENCE)
          .because("transport calls services; only repositories touch persistence"));
}
```

```json
{ "name": "archunit", "cmd": ["./mvnw", "-q", "test"] }
{ "name": "archunit", "cmd": ["./gradlew", "test"] }
```

- These are two forms of one entry: keep the one that matches the build. Every JVM pack's ArchUnit rule lives in the same test class and runs through this single `archunit` entry. `..persistence..` also matches `jakarta.persistence` and `javax.persistence` (`EntityManager`, `@PersistenceContext`).
- Create the store once, then commit it. Set `freeze.store.default.allowStoreCreation=true` in `src/test/resources/archunit.properties`, or pass `-Darchunit.freeze.store.default.allowStoreCreation=true` (Maven passes it through; Gradle's test JVM doesn't). Then remove the setting: without it, a missing store fails the build (`StoreInitializationFailedException`) instead of silently freezing everything.
- `..mapper..` is for MyBatis mapper interfaces. If that package holds MapStruct DTO mappers, which controllers may use, remove it and rely on `org.apache.ibatis..` (and on `@Mapper` in the spring-boot rule).
- A brand-new frozen rule records whatever violates it on its first run. Accept current violations deliberately with `-Darchunit.freeze.refreeze=true`.

**PMD 7, ratchet** (`format: "sarif"`, `report` file). The ruleset covers the exception anti-patterns (swallowed, flattened or raw exceptions, `printStackTrace`) plus a few hygiene rules. `Optional` misuse, records, sealed switches and stream style have no PMD rule here; review covers them.

```xml
<!-- config/pmd/ruleset.xml -->
<ruleset name="project" xmlns="http://pmd.sourceforge.net/ruleset/2.0.0">
  <description>Project rules</description>
  <rule ref="category/java/errorprone.xml/EmptyCatchBlock"/>
  <rule ref="category/java/errorprone.xml/AvoidCatchingGenericException"/>
  <rule ref="category/java/bestpractices.xml/PreserveStackTrace"/>
  <rule ref="category/java/bestpractices.xml/AvoidPrintStackTrace"/>
  <rule ref="category/java/bestpractices.xml/SystemPrintln"/>
  <rule ref="category/java/design.xml/AvoidThrowingRawExceptionTypes"/>
  <rule ref="category/java/bestpractices.xml/LooseCoupling"/>
  <rule ref="category/java/bestpractices.xml/UnusedPrivateField"/>
  <rule ref="category/java/bestpractices.xml/UnusedPrivateMethod"/>
</ruleset>
```

```json
{ "name": "pmd", "cmd": ["pmd", "check", "--no-progress", "--no-cache", "-d", "src/main/java", "-R", "config/pmd/ruleset.xml", "-f", "sarif", "-r", ".clean-claude/.tmp/pmd.sarif"], "baseline": ".clean-claude/baselines/pmd.json", "format": "sarif", "report": ".clean-claude/.tmp/pmd.sarif" }
```

- PMD exits 4 when it finds violations; the ratchet reads the report either way.
- With a relative `-d`, URIs are relative to the repo root; with an absolute `-d`, they are `file://` URIs. Both become repo-relative keys. List several modules as `-d a/src/main/java,b/src/main/java`.
- `AvoidCatchingGenericException` moved from `design` to `errorprone` in PMD 7; the old path warns and goes away in PMD 8. Pass `--aux-classpath` with the compiled classpath to sharpen type-aware rules (`LooseCoupling`, `PreserveStackTrace`).
