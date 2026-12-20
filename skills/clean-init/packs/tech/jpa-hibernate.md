---
id: jpa-hibernate
layer: technology
kind: library
versions: "6.x || 7.x"
upstream: maven:org.hibernate.orm:hibernate-core
checked: 2026-12-20
extends: [java]
applies: ["**/*.java", "**/*.kt"]
summary: Fetch plans without N+1, lazy-by-default associations, identity-safe entities, honest bulk updates and migration-owned schemas for JPA/Hibernate and Spring Data JPA
detect:
  files: [pom.xml, build.gradle, build.gradle.kts, "**/pom.xml", "**/build.gradle", "**/build.gradle.kts"]
  contains: [spring-boot-starter-data-jpa, hibernate-core, jakarta.persistence]
---
## Idioms

- **Every to-one association is `fetch = LAZY`.** JPA defaults `@ManyToOne` and `@OneToOne` to EAGER; collections are already lazy. Then choose the fetch plan per use case, in the repository:
  - `join fetch` in a `@Query` (`select i from Invoice i join fetch i.customer where i.status = :status`);
  - `@EntityGraph(attributePaths = {"customer", "lines"})` on a Spring Data method;
  - batch loading for the rest: `spring.jpa.properties.hibernate.default_batch_fetch_size=50`, or `@BatchSize` on a collection.
- **Paginate the root, then fetch the collections.** `join fetch` of a collection plus `Pageable` makes Hibernate apply the limit in memory over every joined row. Set `spring.jpa.properties.hibernate.query.fail_on_pagination_over_collection_fetch=true` so it throws instead. Page over ids (`select i.id ... order by ...`), then load `where i.id in :ids` with the fetch.
- **Turn off open-in-view:** `spring.jpa.open-in-view=false`. Boot registers `OpenEntityManagerInViewInterceptor` by default and warns at startup. With it on, lazy loads in controllers and serializers run hidden queries outside the service's transaction. After switching it off, a `LazyInitializationException` means the fetch plan is missing: fix the query. Don't turn on `enable_lazy_load_no_trans` or EAGER.
- **Reads that don't modify use projections:** a record or interface projection (`select new com.example.billing.InvoiceRow(i.id, i.total, c.name) from Invoice i join i.customer c`), with `@Transactional(readOnly = true)` on the service.
- **Entity identity:**
  - `equals` compares the id only when it is non-null, with a proxy-safe type check.
  - `hashCode` is constant per class, so the entity stays findable in a `HashSet` after `persist` assigns the id.
  - Or base both on an immutable natural key (`@NaturalId`).

  ```java
  @Override public boolean equals(Object o) {
    if (this == o) return true;
    if (!(o instanceof Invoice other)) return false;   // instanceof also accepts Hibernate proxies
    return id != null && id.equals(other.getId());     // getter: a proxy's fields are empty
  }
  @Override public int hashCode() { return Invoice.class.hashCode(); }
  ```

  ```kotlin
  override fun equals(other: Any?): Boolean {
    if (this === other) return true
    if (other !is Invoice) return false   // not javaClass: a lazy proxy's javaClass is the proxy subclass
    return id != null && id == other.id   // other.id calls the (open) getter, so it works on proxies
  }
  override fun hashCode() = Invoice::class.hashCode()
  ```

- **Bidirectional associations have one owner:** the side holding the FK (`@ManyToOne`, or the side without `mappedBy`). Only changes to the owner are written. Keep both sides in sync with methods on the parent:

  ```java
  public void addLine(InvoiceLine line) { lines.add(line); line.setInvoice(this); }
  public void removeLine(InvoiceLine line) { lines.remove(line); line.setInvoice(null); }
  ```

  Use `cascade = ALL, orphanRemoval = true` only for children owned by the parent (invoice lines), never on `@ManyToOne` or `@ManyToMany`. Map `@ManyToMany` as a `Set`.
- **Managed entities need no `save()`.** Inside a transaction, changes to an entity loaded from the persistence context are flushed at commit (dirty checking). Call `save`/`persist` for new entities.
- **`@Version` for optimistic locking** on aggregates that concurrent requests update (balances, stock, status). Handle `OptimisticLockingFailureException` at the edge (409) or retry in the service.
- **Queries that outgrow a method name** move to `@Query` (JPQL, or `nativeQuery = true` for vendor SQL). Dynamic filters use `Specification` or Querydsl, not one derived method per combination.
- **Kotlin entities:**
  - a regular `class` with `var` properties and `var id: Long? = null`, never a `data class` (its `equals`/`hashCode`/`toString` use every property and touch lazy associations);
  - `kotlin("plugin.jpa")` generates the no-arg constructor. Since Kotlin 2.3.20 it also opens `@Entity`/`@Embeddable`/`@MappedSuperclass` classes. On older Kotlin, add `allOpen { annotation("jakarta.persistence.Entity"); annotation("jakarta.persistence.Embeddable"); annotation("jakarta.persistence.MappedSuperclass") }`, or lazy proxies can't be created.
  - The `allOpen {}` block comes from `kotlin("plugin.allopen")`; `kotlin("plugin.spring")` also applies it. Non-Spring builds on older Kotlin must apply `plugin.allopen` explicitly.
  - In Maven, `<plugin>jpa</plugin>` needs the `kotlin-maven-noarg` dependency. Since 2.3.20 that dependency implicitly includes `kotlin-maven-allopen`. Before 2.3.20, add `<plugin>all-open</plugin>`, the `all-open:annotation=jakarta.persistence.Entity` options and the `kotlin-maven-allopen` dependency.
- **Hibernate 7** (Boot 4) implements Jakarta Persistence 3.2. It removed `Session#save`, `update`, `saveOrUpdate`, `delete` and `load` (use `persist`, `merge`, `remove`, `getReference`), `@Proxy`, and `@Where` (use `@SQLRestriction`). `hibernate-jpamodelgen` is now `hibernate-processor`.

## LLM anti-patterns

- **N+1 by construction:**
  - `findAll()` followed by `invoice.getCustomer().getName()` in a loop or in a DTO mapper;
  - a `@OneToMany` touched per row in a serializer;
  - `FetchType.EAGER` added to "fix" a `LazyInitializationException`, which loads the graph on every query, including ones that don't need it.
- **Lombok `@Data`/`@EqualsAndHashCode`/`@ToString` or a Kotlin `data class` on entities.** All-fields `equals`/`hashCode` breaks `Set` membership once the id is assigned. `toString` walks lazy associations, causing queries, `LazyInitializationException` or a `StackOverflowError` on bidirectional links.
- **Setting only the inverse side** (`invoice.getLines().add(line)` without `line.setInvoice(invoice)`): the FK stays null.
- **Bulk updates that skip the persistence context.** `@Modifying @Query("update Invoice i set i.status = 'VOID' where ...")` runs SQL directly: loaded entities keep stale state, and `@Version`, lifecycle callbacks and cascades are skipped. Use `@Modifying(flushAutomatically = true, clearAutomatically = true)` and don't reuse loaded entities afterwards, or run the bulk operation in its own transaction. A declared `@Modifying` method gets no transaction from Spring Data, so call it from a `@Transactional` service method (or annotate the repository method); otherwise it fails at runtime (`TransactionRequiredException`, which Spring surfaces as `InvalidDataAccessApiUsageException`).
- **A derived `deleteByCustomerId` for mass deletes.** It loads every row and deletes them one by one (for `@PreRemove`). Use a `@Modifying @Query("delete ...")` when callbacks aren't needed.
- **`saveAll` of thousands of rows with `GenerationType.IDENTITY`.** Hibernate disables JDBC insert batching for identity ids. Use `SEQUENCE` (pooled) with `hibernate.jdbc.batch_size`, and flush/clear in chunks.
- **Derived-query sprawl:** `findByStatusAndCustomerIdAndCreatedAtBetweenAndDeletedFalseOrderByCreatedAtDesc` and its five siblings. Use `@Query`, a `Specification`, or a projection.
- **`spring.jpa.hibernate.ddl-auto=update`** (or `create`) outside a throwaway local database, and `@Column(nullable = false)` as the only constraint, assuming Hibernate keeps the schema right.
- **Calling `session.save()`/`saveOrUpdate()`** on Hibernate 7, or `javax.persistence` imports in a Boot 3/4 project.

## When not to

- EAGER is acceptable for a tiny, always-needed `@ManyToOne` to reference data (a currency), but prefer LAZY plus a fetch in the queries that need it.
- Bidirectional mappings are optional. A unidirectional `@ManyToOne` plus a repository query is often simpler than a large `@OneToMany` collection that's rarely loaded whole.
- Bulk `@Modifying` queries are right for batch jobs and maintenance (expiring sessions, archiving). Just don't mix them with loaded entities in one transaction.
- Reporting queries and heavy reads may skip entities entirely: use projections, `JdbcClient` or jOOQ, kept in the repository layer.
- Hibernate 6 / Boot 3 projects keep `@Where` and `Session#save` until they upgrade, but new code should already use `persist`/`merge`.

## Checks

**ArchUnit: to-one associations are LAZY.** Plain `mvn test` / `./gradlew test`, **native baseline** (`FreezingArchRule`, store as in the java pack). Add it to the same `ArchitectureTest` class. ArchUnit reads annotation defaults, so a bare `@ManyToOne` fails like an explicit `EAGER`; `fetch = LAZY` passes. Kotlin mapping annotations land on fields, so the rule covers Kotlin entities too. In a Kotlin test class, write the predicate as `DescribedPredicate.describe<JavaAnnotation<*>>("…") { a -> … }` with `ManyToOne::class.java`, and the rule as `@ArchTest val toOneAssociationsAreLazy = FreezingArchRule.freeze(...)`.

```java
static final DescribedPredicate<JavaAnnotation<?>> EAGER_TO_ONE = DescribedPredicate.describe(
    "@ManyToOne/@OneToOne without fetch = LAZY",
    a -> (a.getRawType().isEquivalentTo(ManyToOne.class) || a.getRawType().isEquivalentTo(OneToOne.class))
        && a.get("fetch").map(f -> ((JavaEnumConstant) f).name().equals("EAGER")).orElse(true));

@ArchTest
static final ArchRule to_one_associations_are_lazy = FreezingArchRule.freeze(
    noMembers().should().beAnnotatedWith(EAGER_TO_ONE)
        .because("JPA defaults to-one associations to EAGER; fetch per query instead"));
```

It runs through the java pack's single `archunit` checks entry (`["./mvnw", "-q", "test"]` or `["./gradlew", "test"]`, whichever matches the build); don't add a second entry.

**Schema ownership, plain:** a migration tool (Flyway or Liquibase) owns the schema, and Hibernate only validates it. In Boot 4, add `spring-boot-starter-flyway` (or `-liquibase`) plus the database module (`flyway-database-postgresql`, …).

```properties
# src/main/resources/application.properties (production profile)
spring.jpa.hibernate.ddl-auto=validate
spring.jpa.open-in-view=false
spring.jpa.properties.hibernate.query.fail_on_pagination_over_collection_fetch=true
```

- With Flyway or Liquibase on the classpath, Boot already defaults `ddl-auto` to `none`; `validate` makes startup fail when entities and the schema disagree. Without a schema manager, an embedded database defaults to `create-drop`.
- Migrations run in the integration tests (`@SpringBootTest` or `@DataJpaTest` against Testcontainers), so a `validate` failure or a broken migration fails `mvn verify` / `./gradlew check`. Never edit an applied migration; add a new one.
- **Layering:** the spring-boot pack's ArchUnit rule already treats `@Entity` types, Spring Data repositories and `jakarta.persistence` as persistence. Without Spring, use the java pack's rule, which covers `..persistence..` and `org.hibernate..`.
- N+1 has no static check. Assert query counts in repository tests (Hibernate `Statistics` via `hibernate.generate_statistics=true`, or a datasource-proxy assertion library the project already uses).
