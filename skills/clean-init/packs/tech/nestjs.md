---
id: nestjs
layer: technology
kind: framework
versions: ">=10.0 <13"
upstream: npm:@nestjs/core
checked: 2026-12-20
extends: [typescript]
applies: ["**/*.ts"]
summary: NestJS providers and DI, thin controllers, DTO validation, exception filters and module boundaries
detect:
  files: ["**/package.json"]
  contains: ["@nestjs/core"]
---
## Idioms

- **Everything with collaborators is a provider.** `@Injectable()` services, repositories, clients and config are registered in a module's `providers` and arrive through the constructor. Nest owns their lifetime (singletons by default).
- **Thin controllers:** bind and validate input → call one service method → return a response DTO. No queries, no transactions, no branching on business state.

  ```ts
  @Controller("invoices")
  export class InvoicesController {
    constructor(private readonly billing: BillingService) {}

    @Post(":id/payments")  // 201 is already the POST default; @CurrentUser() is the project's param decorator
    pay(@Param("id", ParseUUIDPipe) id: string, @Body() body: PaymentCreateDto, @CurrentUser() user: User): Promise<PaymentReadDto> {
      return this.billing.pay(id, body, user);
    }
  }
  ```

- **Validate with DTOs and one global pipe.** class-validator DTOs plus `app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))`. Without `whitelist`, unknown fields (`isAdmin`) flow straight into `create(body)`. Nest 12 adds Standard Schema (zod, valibot, ArkType): `StandardSchemaValidationPipe` from `@nestjs/common` and `@Body({ schema })`. Use whichever the project already uses; the class-validator path remains fully supported.
- **Domain errors, one exception filter.** Services throw domain errors; a `@Catch(DomainError)` filter maps them to statuses with one table. Register it as `{ provide: APP_FILTER, useClass: DomainErrorFilter }` so it can inject a logger. Nest's built-in filter already turns `HttpException`s into responses and unknown errors into a 500 without leaking details.
- **Module boundaries.** A feature module (`BillingModule`) owns its controller, service and repository and `exports` only the service other modules may use. Other modules import `BillingModule`; they never list `BillingService` in their own `providers` (that creates a second instance).
- **Use the ORM integration's repository.** TypeORM's `@InjectRepository(Invoice) Repository<Invoice>` and MikroORM's `EntityRepository` already are repositories; custom repository classes add domain queries, not another wrapper. With Prisma, inject one `PrismaService` (see the prisma pack) into feature repositories.
- **Config through `@nestjs/config`:** `ConfigModule.forRoot({ validate })` or `registerAs` namespaces, validated at boot, injected via `ConfigService` or `ConfigType<typeof billingConfig>`. No `process.env` in services.
- **Lifecycle hooks** (`onModuleInit`, `onApplicationShutdown`) for connecting and closing clients; call `app.enableShutdownHooks()` so they run on `SIGTERM`.
- **Testing:** `Test.createTestingModule({ ... }).overrideProvider(PaymentsGateway).useValue(fake)`, not `jest.mock` of import paths.
- **Interceptors** for cross-cutting response shaping (serialisation, timing), **guards** for authz, **pipes** for input. Each in its own role, not mixed into controllers.

### Version notes

- **Nest 11** made Express 5 the default: wildcard routes and `forRoutes()` paths need names (`{*splat}`, not `*`).
- **Nest 12** ships its packages as ESM (CommonJS apps keep working via `require(esm)`), needs Node 20.19+/22.12+, and `@nestjs/schematics` 12 peers on TypeScript 6. It runs lifecycle hooks by module hierarchy level, and `@Optional()` is no longer inherited by a redeclared constructor.

## LLM anti-patterns

- **`new SomeService()` inside a controller or service**, or a static `getInstance()`. It bypasses DI, so overrides in tests and configured dependencies are lost.
- **Prisma or `Repository<T>` calls directly in controllers**, plus transactions started there.
- **try/catch in every handler that returns `{ success: false }` with 200**, or that catches everything and rethrows `new InternalServerErrorException()`, losing the domain error.
- **Services throwing `NotFoundException`/`HttpException`.** It ties domain code to HTTP and breaks reuse from queues, crons and microservice transports. Throw domain errors; the filter maps them.
- **DTOs without `whitelist`**, DTOs that are interfaces (no runtime metadata, so nothing is validated), and DTO properties with no decorators (silently stripped once `whitelist` is on, rejected with `forbidNonWhitelisted`).
- **`forwardRef(() => X)` to fix a circular dependency.** It hides a design problem: two services that need each other usually share a third concern (extract it) or one should emit an event. Same for module cycles.
- **`@Global()` on feature modules** to avoid importing them; only truly app-wide infra (config, logger, Prisma) is global.
- **`Scope.REQUEST` providers** to pass the user around. Request scope bubbles up to every provider that injects them, so the whole chain is rebuilt per request. Pass the user as an argument, or use `AsyncLocalStorage` (`nestjs-cls`).
- **Re-providing an imported module's service** in a second module's `providers`.
- **Entities returned straight from controllers**, leaking columns like `passwordHash`. Map to a response DTO, or use `ClassSerializerInterceptor` with `@Exclude()`.
- **`process.env.X` read in services** instead of injected config.

## When not to

- Don't wrap the ORM in a generic `BaseRepository<T>` with `findAll`/`findOne`/`create` when `@InjectRepository` already gives `Repository<T>`. Add a custom repository only for real domain queries.
- Don't create a module, interface and injection token for something with one implementation and no test seam. A plain `@Injectable()` class is enough; `useClass` swaps it in tests.
- Don't split an app into microservices (`@nestjs/microservices`) to get "module boundaries". Modules already give them in-process.
- Plain helper functions (formatting, pure calculations) don't need to be providers.
- Don't enable `erasableSyntaxOnly`: constructor parameter properties are the Nest idiom.

## Checks

The typescript pack's ESLint config and `eslint` entry (ratchet, `eslint-json`) cover Nest. Point its layering object at controllers and other transports:

```js
{
  files: ["src/**/*.controller.ts", "src/**/*.resolver.ts", "src/**/*.gateway.ts"],
  rules: {
    "no-restricted-imports": ["error", { patterns: [{
      group: ["**/*.repository", "**/*.repository.js", "**/prisma.service", "**/prisma.service.js", "@prisma/client", "**/generated/prisma/**", "typeorm", "@mikro-orm/*"],
      allowTypeImports: true,
      message: "Controllers call services; only repositories touch persistence.",
    }] }],
  },
},
```

- Constructor injection is typed, so `import type` does not satisfy Nest's DI. A controller that needs a repository *at runtime* still trips the rule, which is the point.
- `@typescript-eslint/no-floating-promises` matters for `onModuleInit` hooks and event handlers: an unawaited `connect()` fails after boot "succeeded".
- Optional, if the project wants the module graph enforced: `npx madge --circular --extensions ts src` as a **plain** check, only when it passes today.
