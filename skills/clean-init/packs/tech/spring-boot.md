---
id: spring-boot
layer: technology
kind: framework
versions: "3.x || 4.x"
upstream: maven:org.springframework.boot:spring-boot
checked: 2026-12-20
extends: [java]
applies: ["**/*.java", "**/*.kt"]
summary: Constructor injection, proxy-safe transactions, DTOs at the edge, ProblemDetail errors and typed config for Spring Boot 3.x/4.x (Java and Kotlin)
detect:
  files: [pom.xml, build.gradle, build.gradle.kts, "**/pom.xml", "**/build.gradle", "**/build.gradle.kts"]
  contains: [spring-boot, org.springframework.boot]
---
## Idioms

- **Constructor injection, one constructor, no `@Autowired`.** In Java, use `private final` fields (or Lombok's `@RequiredArgsConstructor` if the project uses Lombok). In Kotlin, use the primary constructor:

  ```kotlin
  @Service
  class BillingService(private val invoices: InvoiceRepository, private val clock: Clock) { ... }
  ```

- **Kotlin needs `kotlin("plugin.spring")`** (start.spring.io adds it). Kotlin classes are final, and the plugin opens `@Component`/`@Service`/`@Configuration`/`@Transactional`/`@Async`/`@Cacheable` classes so CGLIB proxies can subclass them.
- **Transactions belong to the service method that does the unit of work.** Use `@Transactional` on public service methods called from outside the bean, and `@Transactional(readOnly = true)` on query methods. Controllers and repositories don't declare them. The CRUD methods Spring Data repositories inherit (`save`, `findById`, …) are already transactional.
- **Proxy rules (Framework 6+, proxy mode):**
  - Only calls coming through the proxy are intercepted. `this.charge()` inside the same class skips `@Transactional`, `@Async`, `@Cacheable` and `@Retryable`.
  - Private methods are never intercepted. Protected and package-private methods are, for class-based proxies only (since 6.0).
  - Fix self-invocation by moving the method to another bean, or by using `TransactionTemplate`.
- **Rollback rules:** by default, only unchecked exceptions (`RuntimeException`, `Error`) roll back. A checked exception commits whatever was written.
  - Use `rollbackFor = ...`, or set it globally (Framework 6.2+ / Boot 3.4+) with `@EnableTransactionManagement(rollbackOn = RollbackOn.ALL_EXCEPTIONS)`.
  - **Kotlin:** `class PaymentDeclined : Exception()` is a checked type to Spring even though Kotlin has no checked exceptions. Extend `RuntimeException`.
- **After-commit side effects** (emails, messages, webhooks) go in `@TransactionalEventListener(phase = AFTER_COMMIT)` or an outbox, not inside the transaction. Don't hold a DB transaction open across slow HTTP calls.
- **DTOs at the edge.** Controllers take a `@Valid @RequestBody` request record (or Kotlin `data class`) and return a response record that the service builds or maps. Return `ResponseEntity` only when the status or headers vary.
- **Errors mapped once.** A `@RestControllerAdvice` maps domain exceptions to RFC 9457 `ProblemDetail`. Extend `ResponseEntityExceptionHandler` so Spring MVC's own exceptions use the same shape, or set `spring.mvc.problemdetails.enabled=true`.

  ```java
  @RestControllerAdvice
  class ApiErrors extends ResponseEntityExceptionHandler {
    @ExceptionHandler(InvoiceNotFound.class)
    ProblemDetail notFound(InvoiceNotFound e) { return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, e.getMessage()); }
  }
  ```

- **Typed config:** `@ConfigurationProperties("billing") @Validated record BillingProperties(@NotNull Duration paymentTimeout, URI gatewayUrl) {}`, registered with `@ConfigurationPropertiesScan`. A single constructor implies constructor binding, so `@ConstructorBinding` isn't needed. In Kotlin, use a `data class` with `val`s (see the kotlin pack for `@field:` on 2.0–2.3).
- **Namespaces and versions:**
  - Boot 3+ is `jakarta.*` (servlet, persistence, validation, annotation); `javax.*` imports are Boot 2.
  - Boot 4 adds Jakarta EE 11, Spring Framework 7 and Jackson 3 (`tools.jackson.*`). To customise JSON, define a `JsonMapper` bean or a `JsonMapperBuilderCustomizer`; an `ObjectMapper` bean no longer replaces Boot's mapper.
  - Boot 4 starters are modular (`spring-boot-starter-webmvc`, plus `-test` starters per module), and Flyway and Liquibase need `spring-boot-starter-flyway`/`-liquibase`.
  - Kotlin ≥ 2.2 is required, and Undertow is gone.
- **HTTP clients:** `RestClient` (6.1+). `RestTemplate` is deprecated for removal as of Framework 7.1 (Boot 4.2), and so are `RestTemplateBuilder` and `TestRestTemplate`.

## LLM anti-patterns

- **Field injection:** `@Autowired private InvoiceRepository repo;` in Java, `@Autowired lateinit var repo: InvoiceRepository` in Kotlin. Also setter injection used for required collaborators.
- **`@Transactional` that never applies:**
  - on a `private` method;
  - on a method called from the same class;
  - on a final Kotlin class without the spring plugin;
  - in a `@PostConstruct`.
- **`@Transactional` on controllers**, on every repository method, or "to be safe" on the whole class including methods that call remote services.
- **Catching an exception inside `@Transactional` and continuing** after an inner `REQUIRED` call failed. The transaction is already marked rollback-only, and the commit throws `UnexpectedRollbackException`.
- **Entities over the wire:**
  - controllers returning `@Entity` objects or `Page<Entity>`;
  - accepting an entity as `@RequestBody` (mass assignment, lazy-loading exceptions or hidden queries, Jackson recursion on bidirectional links).
- **`ResponseStatusException` or `ResponseEntity` built in services,** or `try/catch` in every controller method. Use domain exceptions and one advice.
- **`@Value("${...}")` scattered across beans,** and `Environment.getProperty` in services.
- **Outdated APIs:**
  - `javax.*` imports and `WebSecurityConfigurerAdapter` (gone since Spring Security 6; declare a `SecurityFilterChain` bean);
  - `@MockBean`/`@SpyBean`, removed in Boot 4 (use `@MockitoBean`/`@MockitoSpyBean`);
  - `RestTemplate` in new code;
  - `TestRestTemplate` from `@SpringBootTest` on Boot 4, which needs `@AutoConfigureTestRestTemplate` (prefer `RestTestClient`);
  - the old `@EntityScan` package (Boot 4: `org.springframework.boot.persistence.autoconfigure`).
- **`@SpringBootTest` for everything,** where a `@WebMvcTest` or `@DataJpaTest` slice would do.

## When not to

- `@Autowired` fields are fine in test classes. A circular dependency is a design problem: split the bean, don't reach for `@Lazy` or setter injection.
- A service method that makes one repository call needs no `@Transactional` of its own.
- If the API already has an error envelope that clients depend on, keep it in the advice instead of switching to `ProblemDetail`.
- One `@Value` in a single small bean is fine. Move to `@ConfigurationProperties` once settings form a group or are shared.
- Thin CRUD controllers that call a repository directly (backend-service "Relax"): record each one in the project profile (`.clean-claude/`). It is frozen only as an existing violation (`refreeze` once, when it is introduced). Don't loosen the rule or exclude packages for it.
- Boot 3.x projects keep Jackson 2, `@MockBean` (deprecated since 3.4) and the classic starters until they upgrade. Don't mix Boot 4 APIs in.

## Checks

**ArchUnit, plain `mvn test` / `./gradlew test`, native baseline** (`FreezingArchRule`; store setup and the `archunit` checks entry as in the java pack). In Spring projects, this rule **replaces** the java pack's `transport_does_not_touch_persistence`: delete that field. Both of its lists are a strict superset of the java pack's.
- **Transport:** any `@Controller`/`@RestController` (so package-by-feature layouts are covered), plus everything in the java pack's transport packages (functional `RouterFunction` handlers, WebFlux handlers).
- **Persistence:** the java pack's packages, plus `org.springframework.orm`/`r2dbc`, Spring Data repositories, `@Repository` beans, MyBatis `@Mapper` interfaces and `@Entity` types.
- Spring Data's `Pageable`/`Page` (`org.springframework.data.domain`) stay allowed.
- **Server-rendered MVC** (Thymeleaf, JSP) where entities are form-backing `@ModelAttribute`s: drop the `@Entity` clause, or the whole app freezes. The rule still blocks repositories in controllers. Keep `@InitBinder` `setAllowedFields(...)` on every form.

```java
@AnalyzeClasses(packages = "com.example", importOptions = ImportOption.DoNotIncludeTests.class)
class ArchitectureTest {
  static final String[] TRANSPORT = {"..web..", "..controller..", "..rest.."};
  static final DescribedPredicate<JavaClass> PERSISTENCE =
      resideInAnyPackage("..repository..", "..persistence..", "org.hibernate..", "java.sql..", "javax.sql..",
              "org.jooq..", "org.jdbi..", "org.mybatis..", "org.apache.ibatis..", "..mapper..",
              "org.springframework.jdbc..", "org.springframework.orm..", "org.springframework.r2dbc..")
          .or(assignableTo(org.springframework.data.repository.Repository.class))
          .or(annotatedWith(org.springframework.stereotype.Repository.class))
          .or(annotatedWith("org.apache.ibatis.annotations.Mapper"))  // by name: no MyBatis compile dependency
          .or(annotatedWith(jakarta.persistence.Entity.class));

  @ArchTest
  static final ArchRule transport_does_not_touch_persistence = FreezingArchRule.freeze(
      noClasses().that().areMetaAnnotatedWith(org.springframework.stereotype.Controller.class)
          .or().resideInAnyPackage(TRANSPORT)
          .should().dependOnClassesThat(PERSISTENCE)
          .because("transport calls services; only repositories touch persistence"));
}
```

Kotlin (`src/test/kotlin`), same rule:

```kotlin
@AnalyzeClasses(packages = ["com.example"], importOptions = [ImportOption.DoNotIncludeTests::class])
class ArchitectureTest {
  private val persistence =
    resideInAnyPackage("..repository..", "..persistence..", "org.hibernate..", "java.sql..", "javax.sql..",
      "org.jooq..", "org.jdbi..", "org.mybatis..", "org.apache.ibatis..", "..mapper..",
      "org.springframework.jdbc..", "org.springframework.orm..", "org.springframework.r2dbc..")
      .or(assignableTo(org.springframework.data.repository.Repository::class.java))
      .or(annotatedWith(org.springframework.stereotype.Repository::class.java))
      .or(annotatedWith("org.apache.ibatis.annotations.Mapper"))
      .or(annotatedWith(jakarta.persistence.Entity::class.java))

  @ArchTest
  val transportDoesNotTouchPersistence = FreezingArchRule.freeze(
    noClasses().that().areMetaAnnotatedWith(org.springframework.stereotype.Controller::class.java)
      .or().resideInAnyPackage("..web..", "..controller..", "..rest..")
      .should().dependOnClassesThat(persistence)
      .because("transport calls services; only repositories touch persistence"))
}
```

```json
{ "name": "archunit", "cmd": ["./mvnw", "-q", "test"] }
{ "name": "archunit", "cmd": ["./gradlew", "test"] }
```

- This is the java pack's single `archunit` entry; keep the form that matches the build.
- Fails: a controller that injects or calls a repository, a MyBatis mapper or `Jdbi`, or returns an entity; a `..web..` router handler that injects a repository. Passes: a controller or handler that calls a service and returns a record.
- Imports come from `com.tngtech.archunit.core.domain.JavaClass.Predicates` and `com.tngtech.archunit.core.domain.properties.CanBeAnnotated.Predicates`. Add your store's template packages (e.g. `org.springframework.data.mongodb.core..`) to `PERSISTENCE`, and see the java pack's note on `..mapper..` vs MapStruct.
