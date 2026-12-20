---
id: typescript
layer: technology
kind: language
versions: ">=5.0 <8"
upstream: npm:typescript
checked: 2026-12-20
applies: ["**/*.ts", "**/*.tsx", "**/*.js", "**/*.jsx", "**/*.mjs", "**/*.cjs"]
summary: TypeScript and plain JavaScript (Node or browser) idioms, type-safety shortcuts models take, promise handling and ESLint/tsc checks
detect:
  files: ["**/package.json"]
---
## Idioms

- **Plain JS projects get the same rules** minus the types: JSDoc types only where the project already uses `checkJs`, and the promise and module rules below apply in full.
- **Narrow, don't assert.** `typeof`, `in`, `instanceof`, discriminated unions (`kind: "card" | "bank"`) and user-defined guards (`(x): x is Invoice`) give the compiler proof. `as` gives it a promise you might break.
- **`unknown` at every boundary.** `JSON.parse`, `res.json()`, `req.body`, message payloads, `catch (err)`. Parse once into a typed value with the schema library the project already uses (zod, valibot, class-validator, ajv). If there is none, write a small guard; don't add a library for one endpoint.

  ```ts
  const InvoiceCreate = z.object({ customerId: z.string().uuid(), amountMinor: z.number().int().positive() });
  type InvoiceCreate = z.infer<typeof InvoiceCreate>;   // one source of truth: no hand-written twin interface
  const body = InvoiceCreate.parse(req.body);            // unknown in, typed out
  ```

- **`satisfies`** (4.9+) checks a literal against a type without widening it: `const STATUS = { ... } satisfies Record<DomainErrorCode, number>`.
- **Union literals over `enum`.** `type Status = "draft" | "paid"` or `as const` objects with `(typeof X)[keyof typeof X]`. They erase to nothing, work with `erasableSyntaxOnly` (5.8+) and Node's built-in type stripping, and don't produce numeric reverse mappings. Keep `enum` where the codebase already standardised on it.
- **Exhaustive switches:** a `default` that assigns to `never` (`const _exhaustive: never = s`), or the `switch-exhaustiveness-check` rule. Adding a union member then breaks the build where it matters.
- **Every promise is awaited, returned, or explicitly handed off** (`void queue.start()` with a comment why, or `.catch(log)`). Parallel work is `await Promise.all(items.map(fn))`, or `Promise.allSettled` when one failure must not cancel the rest. Sequential work is `for (const x of items) await fn(x)`.
- **Import from the owning module**, not through an `index.ts` that re-exports a whole folder. Package entry points (`exports` in a library's `package.json`) are the one place a barrel belongs.
- **Reuse map before new types.** Before declaring `interface User`, look for it: the shared/contracts package in a monorepo, the generated client (Prisma, OpenAPI, GraphQL codegen), the schema's `z.infer`. Derive variants with `Pick`, `Omit`, `Partial` and indexed access instead of copy-pasting fields.
- **`import type`** for type-only imports (`verbatimModuleSyntax` makes it mandatory and keeps ESM output honest).
- **Errors:** throw `Error` subclasses with a `cause` (`new PaymentFailed("…", { cause: err })`). In `catch (err)`, `err` is `unknown`; narrow with `instanceof` before reading `.message`.

### Version notes

- **TypeScript 6.0** changed the defaults to `strict: true`, `module: esnext`, `types: []` (list `"node"` etc. explicitly) and `rootDir` = the tsconfig's directory; **7.0** (native Go compiler, July 2026) keeps them. 6.0 deprecated and 7.0 removes: `baseUrl`, `target: es5`, `downlevelIteration`, `moduleResolution: node`/`node10`/`classic`, `module: amd/umd/system/none`, and `false` for `esModuleInterop`, `allowSyntheticDefaultImports` and `alwaysStrict`. Don't write tsconfigs with them; use `moduleResolution: "nodenext"` (Node) or `"bundler"` (Vite, esbuild, Next).
- **TS 7 ships no compiler API**, so typescript-eslint (peer `typescript <6.1` as of 8.76) can't load it. The official side-by-side setup keeps `typescript` aliased to `@typescript/typescript6` for tools and installs 7 as `@typescript/native`; `tsc` comes from 7, `tsc6` from 6. Follow whichever the project has.

## LLM anti-patterns

- **`any` and `as` to make red squiggles go away:** `as any`, `as unknown as T`, `(err as Error).message`, `{} as Invoice`. Each hides a real gap. Fix the type, narrow, or parse.
- **Non-null `!` sprinkled on lookups** (`map.get(id)!`, `arr.find(...)!`). Handle the missing case or throw a domain error.
- **Hand-written interfaces that duplicate an existing type:** the DTO, the Prisma model, the API client's response type. They drift silently. Import or derive.
- **Floating promises:** `sendEmail(user)` without `await` in a request handler. Errors become unhandled rejections (which crash Node by default) and the response returns before the work is done.
- **`async` callbacks in `forEach`, `filter`, `some`, `reduce`.** `forEach` ignores the returned promises: nothing is awaited and errors escape. `filter(async ...)` keeps everything, because a promise is truthy.
- **`await` in a loop over independent calls** where `Promise.all` was intended, or `Promise.all` over thousands of items with no concurrency limit (use the project's limiter, e.g. `p-limit`).
- **`new Promise` around something that already returns a promise** (the explicit-construction anti-pattern). Wrap only callback APIs, or use `util.promisify` / the `node:*/promises` modules.
- **New `index.ts` barrels in every folder.** They create import cycles, slow test startup and type checking, and defeat tree-shaking in some bundlers.
- **`enum` for a set of strings in a codebase that uses unions**, and numeric enums serialised over the wire.
- **`Function`, `Object`, `{}` as types**, `@ts-ignore` without a reason (use `// @ts-expect-error <why>`, which fails once the error is gone), and `// eslint-disable` for the whole file.

## When not to

- Don't add a validation library to a project that has none just for one boundary. A type guard is enough.
- `as const`, `as` on DOM lookups (`as HTMLInputElement` after a known selector) and test fixtures (`partial as Invoice` in a unit test) are fine.
- Don't rewrite existing `enum`s to unions in an unrelated change.
- Fire-and-forget is legitimate for telemetry and background jobs started at boot. Mark it with `void` and a `.catch`.
- Scripts and one-off migrations can skip the layering checks. They still await their promises.

## Checks

ESLint flat config with typescript-eslint, via clean-claude's **ratchet** (`format: "eslint-json"`). `recommendedTypeChecked` brings `no-floating-promises`, `no-misused-promises` (async in `forEach`), `no-explicit-any` and the `no-unsafe-*` family.

```js
// eslint.config.mjs (ESLint 9+/10, flat config only). Merge into the existing config.
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

// Runtime persistence imports transport must not make. Framework packs add to this one list.
const TRANSPORT_FORBIDDEN = [
  "**/repositories/**", "**/*.repository", "**/*.repository.js", "**/*.repository.ts",
  "**/db", "**/db.js", "**/db.ts", "**/prisma", "**/prisma.js", "**/prisma.ts", "**/lib/prisma*",
  "@prisma/client", "@prisma/client/*", "**/generated/prisma/**", "pg", "mysql2", "mongoose", "typeorm", "knex",
];

export default defineConfig(
  { ignores: ["dist/", "coverage/", "**/generated/"] },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/consistent-type-assertions": ["error", { assertionStyle: "as", objectLiteralTypeAssertions: "never" }],
    },
  },
  {
    // Plain JS: no type info, so only non-type-aware rules.
    files: ["**/*.{js,mjs,cjs,jsx}"],
    extends: [js.configs.recommended],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },  // or every .jsx file is a parsing error
    rules: { "no-promise-executor-return": "error" },
  },
  {
    // Layering: transport doesn't touch persistence. Adjust globs to the project's folders.
    files: ["src/routes/**", "src/controllers/**", "src/**/*.controller.{ts,js}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        group: TRANSPORT_FORBIDDEN,
        allowTypeImports: true,
        message: "Transport calls services; only repositories touch persistence.",
      }] }],
    },
  },
);
```

```json
{ "name": "eslint", "cmd": ["npx", "eslint", "--format", "json", "."], "baseline": ".clean-claude/baselines/eslint.json", "format": "eslint-json" }
```

```json
{ "name": "tsc", "cmd": ["npx", "tsc", "--noEmit"] }
```

- `tsc --noEmit` is **plain**: wire it only if it passes today. Use `["npx", "tsc", "-b"]` for project references, and the project's runner (`pnpm exec`, `yarn`) instead of `npx`.
- **Plain JS:** the TS object's `files` doesn't match `.js`, and `no-floating-promises`/`no-misused-promises` need type information. The JS object above keeps what works without types (`no-async-promise-executor` from `recommended`, `no-promise-executor-return`) plus the layering rule. To get the promise rules in JS, enable `allowJs` + `checkJs` in tsconfig and add the JS globs to the type-checked object.
- Import specifiers can end in `.js` (nodenext) or `.ts` (`allowImportingTsExtensions`, Node type stripping) or have none (bundler), so each pattern lists all three.
- Rule options don't merge across config objects: if two objects match one file, the later `no-restricted-imports` replaces the earlier one. Keep one layering object per directory set and add to `TRANSPORT_FORBIDDEN` rather than adding a second object for the same files.
- `allowTypeImports` lets a controller import a generated *type*; the runtime client stays out.
- `**/prisma` also matches a `prisma/` folder: in transport files, any value import from it counts as persistence and fails; type imports pass.
