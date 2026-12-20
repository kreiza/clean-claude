---
id: express
layer: technology
kind: framework
versions: ">=4.17 <6"
upstream: npm:express
checked: 2026-12-20
extends: [typescript]
applies: ["**/*.ts", "**/*.js"]
summary: Thin Express routers, async error forwarding (4 vs 5), edge validation, one error middleware and an app factory for tests
detect:
  files: ["**/package.json"]
  contains: ['"express"']
---
## Idioms

- **Express 5 is current** (5.x active, Node 18+; 4.x is maintenance-only until December 2027). Check `package.json` before writing handlers: async error handling differs.
  - **5.x:** a rejected promise or a throw in an `async` handler or middleware is forwarded to the error middleware. No wrapper needed.
  - **4.x:** it is **not**. An `async` handler that throws leaves the request hanging and logs an unhandled rejection. Use the project's `asyncHandler` wrapper (or `express-async-errors`) or `try/catch` → `next(err)`.
- **Thin handlers:** parse → call one service function → send. Business rules and queries live in services and repositories, plain modules with injected collaborators.

  ```ts
  // routes/invoices.ts
  export function invoicesRouter(billing: BillingService): Router {
    const router = Router();
    router.post("/:invoiceId/payments", async (req, res) => {        // Express 5: rejections reach errorHandler
      const body = PaymentCreate.parse(req.body);                      // validation at the edge
      const payment = await billing.pay(req.params.invoiceId, body, res.locals.user);
      res.status(201).json(toPaymentRead(payment));
    });
    return router;
  }
  ```

- **Validate at the edge** with the project's schema library (zod, valibot, joi, celebrate, express-validator): body, params and query, once, before the service. Services receive typed values, never `req`.
- **One error-handling middleware**, registered last, with four parameters (`(err, req, res, next)`; Express detects it by arity). It maps domain errors and validation errors to statuses with one table, and hides internals on 5xx:

  ```ts
  const STATUS = new Map<new (...args: never[]) => DomainError, number>([[InvoiceNotFound, 404], [Overpayment, 409]]);
  export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, next) => {
    if (res.headersSent) return next(err);                             // let Express close the connection
    if (err instanceof ZodError) return res.status(422).json({ errors: err.issues });
    if (err instanceof DomainError) {
      const status = [...STATUS].find(([type]) => err instanceof type)?.[1] ?? 400;
      return res.status(status).json({ detail: err.message });
    }
    logger.error({ err }, "unhandled");                                // internals stay in the log
    res.status(500).json({ detail: "Internal error" });
  };
  ```

- **App factory separate from `listen`.** `createApp(deps)` builds and returns the app; `server.ts` creates the clients, calls it and listens. Tests call `createApp(fakes)` with supertest and never bind a port.
- **Wire dependencies in the factory** (composition root): create the pool/Prisma client, repositories and services once and pass them to router factories. No module-level singletons imported by handlers.
- **Graceful shutdown:** on `SIGTERM`, `server.close()`, then close the DB pool and other clients.
- **Express 5 route syntax** (path-to-regexp 8): wildcards are named (`/*splat`, `/{*splat}` to include the root), optional segments use braces (`/:file{.:ext}`), no inline regexes. `req.body` is `undefined` without a body parser, and `req.query` is read-only.
- **Per-request context** goes on `res.locals` (or a typed `Request` augmentation in one `.d.ts`), set by auth middleware.

## LLM anti-patterns

- **Queries and rules in route handlers:** `await prisma.invoice.update(...)`, balance checks, status transitions inside `router.post`.
- **Express 4 assumptions in Express 5 code:** `asyncHandler(...)` wrappers on every route, `express-async-errors` imports, `res.send(404)`, `res.json(obj, status)`, `app.del`, `/*` and `/:id?` paths. They are noise or crash under 5.
- **Express 5 assumptions in Express 4 code:** bare `async` handlers with no wrapper, so a rejection hangs the request.
- **`try/catch` in every handler** that builds its own error JSON (or returns 200 with `{ success: false }`). Throw or `next(err)`; the error middleware maps it.
- **Several error handlers** with different response shapes, or an error handler with three parameters (it is then an ordinary middleware and never runs for errors).
- **Services that take `req`/`res`** or throw `createHttpError(404)`. Services raise domain errors; HTTP stays in the transport layer.
- **`app.listen()` inside `app.ts`**, so importing the app in tests opens a port.
- **Trusting `req.body` without validation**, or `req.body as InvoiceCreate`.
- **Stack traces or `err.message` of unknown errors sent to clients** in production.
- **Missing `app.set("trust proxy", …)` behind a load balancer** when the code reads `req.ip` or sets secure cookies, or `trust proxy: true` when only one hop is trusted.

## When not to

- A small service (a few routes, one feature) can keep its routes in `app.ts`. Split into router modules when a second feature arrives.
- Don't build controller classes, decorators or a DI container on top of Express. If the project wants that structure, it uses NestJS.
- Don't add a generic `BaseController` or `BaseRepository<T>`. Functions taking their collaborators are enough.
- Don't upgrade 4 → 5 inside an unrelated change. Follow the installed major.
- Thin CRUD read endpoints may call a repository directly if the backend-service `Relax` rule and the profile allow it; record the exception in the layering check.

## Checks

The typescript pack's ESLint config and `eslint` entry (ratchet, `eslint-json`) cover Express. Point its layering object at the router folder:

```js
{
  files: ["src/routes/**", "src/routers/**", "src/middleware/**"],
  rules: {
    "no-restricted-imports": ["error", { patterns: [{
      group: ["**/repositories/**", "**/*.repository", "**/*.repository.js", "@prisma/client", "**/generated/prisma/**", "pg", "mysql2", "mongoose", "knex"],
      allowTypeImports: true,
      message: "Routes call services; only repositories touch persistence.",
    }] }],
  },
},
```

- Existing violations go into the ESLint ratchet baseline; new ones fail.
- On Express 4 (`@types/express` 4), `@typescript-eslint/no-misused-promises` (in `recommendedTypeChecked`) flags `async` handlers passed where Express expects a `void` callback. That is the real hanging-request bug: wrap the handler, don't disable the rule. With `@types/express` 5, handlers may return a promise and the rule stays quiet.
