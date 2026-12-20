---
id: nextjs
layer: technology
kind: framework
versions: ">=15.0 <17"
upstream: npm:next
checked: 2026-12-20
extends: [react]
applies: ["**/*.ts", "**/*.tsx"]
summary: Next.js App Router - Server Components by default, a server-only data access layer, Server Actions as public endpoints, caching per major, public env vars and thin route handlers
detect:
  files: ["**/package.json", "**/next.config.*"]
  contains: ['"next"', "nextConfig"]
---
## Idioms

- **Server Components are the default.** A page or layout is a server component that awaits its data and renders. `"use client"` goes on the smallest interactive leaf (a button, a form, a chart), never on a page or layout to use a single hook. Pass server-rendered content into client components as `children`.
- **Data access through one server-only layer** (Next calls it the Data Access Layer). Functions in `data/` (or the project's equivalent) start with `import "server-only"`. They check auth, query, and return a minimal DTO. Pages, actions and route handlers call them. Only this layer reads secrets from `process.env` or imports the DB client. A client component importing such a module fails the build.

  ```ts
  // data/invoices.ts
  import "server-only";
  export const getInvoice = cache(async (id: string) => {
    const user = await requireUser();                                   // auth lives here, not in the page
    const row = await db.invoice.findFirst({ where: { id, ownerId: user.id } });
    return row && { id: row.id, number: row.number, totalMinor: row.totalMinor };  // DTO, not the row
  });
  ```

- **Props crossing to the client are serialised into the page.** Everything a client component receives is visible in the browser, so pass a DTO with only the fields it renders, never the user or DB row.
- **Server Actions are public POST endpoints.** Next gives each action an ID, and anyone can call it with arbitrary arguments. In every action:
  - parse the arguments (`Schema.safeParse(Object.fromEntries(formData))`);
  - authenticate, and authorize the specific resource (ownership: an auth check on the page does not cover the action);
  - delegate to the DAL;
  - return only what the UI needs;
  - invalidate the cache.
- **Caching in 16 depends on one flag.** Check `next.config` for `cacheComponents: true`, which recent `create-next-app` defaults turn on.
  - **Cache Components on:** everything is dynamic until you opt in. Cache with `"use cache"` plus `cacheLife("hours")` and `cacheTag("invoices")` on a function or component. Wrap runtime reads (`cookies()`, `headers()`, `searchParams`, uncached fetches) in `<Suspense>`. The route segment exports (`dynamic`, `revalidate`, `fetchCache`) belong to the previous model, and `runtime` isn't supported.
  - **Cache Components off (the previous model, and Next 15):** `fetch` and `GET` route handlers are **not** cached by default. Opt in with `fetch(url, { cache: "force-cache" })`, `next: { revalidate, tags }`, `unstable_cache` or segment config. Next 14 cached `fetch` by default; that is no longer true.
  - **After a mutation:** `updateTag(tag)` inside the action gives read-your-writes. `revalidateTag(tag, "max")` takes a `cacheLife` profile as its second argument in 16; the one-argument form is deprecated. `revalidatePath` refreshes a route, and `refresh()` reloads uncached data.
- **Request APIs are async.** Write `const { id } = await params`, `await searchParams`, `await cookies()`, `await headers()`. 15 deprecated sync access and 16 removed it. Type pages with the generated `PageProps<"/invoices/[id]">`.
- **Env vars:** only `NEXT_PUBLIC_*` reach the browser, and their values are inlined at **build** time. Anything secret has no prefix and is read only on the server.
- **Route handlers are for non-UI callers:** webhooks, OAuth callbacks, public or mobile APIs. Parse, call the DAL, return a `Response`. Your own UI reads in a server component and writes through an action. It doesn't call its own `/api` routes.
- **`proxy.ts` replaces `middleware.ts`** (16; middleware is deprecated) and does cheap, optimistic redirects. Real authorization lives in the DAL.

## LLM anti-patterns

- **`"use client"` at the top of `page.tsx` or `layout.tsx`**, which turns the whole subtree into client JavaScript and forbids server data fetching below it.
- **`useEffect(() => fetch("/api/invoices"))` in a client component**, backed by a route handler that queries the DB. A server component that calls the DAL does this in one step, with no API route and no loading flicker.
- **Server Actions that trust their input:** no schema parse, no auth check, a `userId` read from a hidden form field, and the updated DB row returned.
- **Secrets in `NEXT_PUBLIC_*`** (`NEXT_PUBLIC_STRIPE_SECRET_KEY`, `NEXT_PUBLIC_DATABASE_URL`), or `process.env.API_KEY` read in a client component.
- **Next 14 caching assumptions:** expecting `fetch` to be cached, or adding `export const dynamic = "force-dynamic"` to every route to "fix stale data". With Cache Components on: mixing segment config into `"use cache"` code, or caching a function that reads `cookies()`.
- **Version slips:** sync `params.id`, `revalidateTag("x")` with one argument, new `middleware.ts` files, `next lint` in scripts (removed in 16).
- **Auth only in `proxy`/middleware or a layout check.** Layouts don't re-run on every navigation, and actions and route handlers bypass them.
- **Business logic and queries in route handlers or actions** instead of the DAL. **Whole DB objects passed as props** to client components.
- **Pages Router idioms in `app/`** (`getServerSideProps`, `next/router`, `_app.tsx`), or the reverse.

## When not to

- In a **Pages Router** project these App Router idioms don't apply. Follow `getServerSideProps`/`getStaticProps` and `pages/api`.
- Highly interactive screens (editors, dashboards with live filters) can be client subtrees. Fetch their data with the project's query library.
- Route handlers are right for webhooks, OAuth callbacks, file downloads and APIs used by other clients.
- Don't turn on `cacheComponents`, rename middleware or migrate caching models in an unrelated change.
- A static export (`output: "export"`) has no server at runtime, so it can't use actions, request APIs or a DAL.

## Checks

checks.json: the typescript pack's `eslint` entry (ratchet, `eslint-json`) covers Next; add no second entry. Extend the config in place. The client/server boundary is enforced by the build, and data access by the shared layering object.

```js
import nextPlugin from "@next/eslint-plugin-next";

// TS and JS objects: add Next's rules next to react-hooks.
extends: [/* ...typescript + react entries, */ nextPlugin.configs["core-web-vitals"]],

// The one layering object: pages, layouts, actions and route handlers are transport; only the DAL touches the DB.
files: [/* ...existing, */ "app/**", "src/app/**", "components/**", "src/components/**"],
```

- **Client boundary, plain:** `import "server-only"` at the top of every DAL and secret-reading module. `next build` then fails when a `"use client"` module imports it, directly or through another file. Run `next build` in CI. It is plain (it must pass today) and usually already exists.
- **Layering:** `import { db } from "@/lib/db"` or `@prisma/client` in a page, action or route handler fails. `import type` passes, and so does importing the DAL (`@/data/invoices`). If the DAL lives under `server/` (T3-style `src/server/`), remove the react pack's `"**/server/**"` entry from `TRANSPORT_FORBIDDEN`. Server components must import it, and `server-only` already guards the client side.
- `@next/eslint-plugin-next` 16 exports flat configs (`recommended`, `core-web-vitals`; `*-legacy` for eslintrc) and runs on ESLint 10. `eslint-config-next`, which `create-next-app` installs, also bundles `eslint-plugin-react`, `jsx-a11y` and `import`, which peer on ESLint ≤ 9. A project using it stays on ESLint 9. Use one or the other, not both.
- `next lint` no longer exists in 16 (`npx @next/codemod@canary next-lint-to-eslint-cli .` migrates the script), and `next build` doesn't lint. The ESLint ratchet entry is the lint check.
