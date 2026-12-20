---
id: react
layer: technology
kind: framework
versions: ">=18.2 <20"
upstream: npm:react
checked: 2026-12-20
extends: [typescript]
applies: ["**/*.tsx", "**/*.jsx"]
summary: React components and hooks - effects only for external sync, derived state in render, state placement, composition, keys, React 19 APIs and react-hooks lint
detect:
  files: ["**/package.json"]
  contains: ['"react"']
---
## Idioms

- **Derive during render.** Totals, filtered lists, `fullName`, "is valid": compute them in the component body. If the props or state already hold the inputs, a value is not state. Wrap it in `useMemo` only when profiling shows a cost and the project doesn't run the React Compiler.
- **Effects synchronise with something outside React**: subscriptions, timers, DOM measurement, non-React widgets. Logic caused by a user action goes in the event handler. Use `key={user.id}` to reset a subtree's state when an identity changes, not an effect that watches the id.

  ```tsx
  // Not: const [visible, setVisible] = useState([]); useEffect(() => setVisible(items.filter(...)), [items, query]);
  const visible = items.filter((item) => item.name.includes(query));
  ```

- **Server data:** use the hooks of the project's data library (`useQuery`, `useSWR`) or a framework loader. If a raw effect fetch can't be avoided, abort it or ignore stale results in the cleanup.
- **Dependency arrays tell the truth.** List everything the effect reads. To read the latest value without re-running, use `useEffectEvent` (19.2+). Objects or functions that keep re-triggering an effect move inside it or out of the component.
- **Lifting state without drilling:** before you add context, pass JSX through `children` or slot props so the middle layers don't relay props. Context fits values that change rarely and are read widely (theme, locale, session); every consumer re-renders when the value changes. A store (Zustand, Redux) with selectors fits global client state that changes often, and only if the project already has one.
- **Compose instead of copy.** A variant is a prop, `children` or a slot (`icon`, `actions`). A family of related parts is a compound component (`<Tabs><Tabs.List/>…</Tabs>`). Don't copy a component to change one line, and don't keep adding booleans (`isPrimary`, `hasIcon`, `isCompact`).
- **Keys are stable ids from the data** (`key={invoice.id}`). An index key reuses the wrong state and DOM once the list reorders, filters or inserts.
- **Props aren't copied into state.** `useState(props.value)` captures only the first render. Read the prop, lift the state, or name it `initialValue` when you really mean "initial".
- **React 19 APIs** (check `package.json`; none exist in 18):
  - `ref` is a regular prop on function components, so new code needs no `forwardRef`.
  - `<Context value={…}>` acts as the provider.
  - `use(promise)` and `use(context)` can be called conditionally. In a client component the promise must be stable: passed from a Server Component, a framework loader or a cache. A promise created during render is recreated on every render, and the Suspense fallback shows again each time.
  - Ref callbacks can return a cleanup.
  - Forms use Actions: `<form action={fn}>`, `useActionState`, `useFormStatus`, `useOptimistic`. They replace a hand-rolled `isSubmitting`/`error` state.
  - **19.2:** `<Activity>`, `useEffectEvent`. **19.3:** `<ViewTransition>` and Fragment refs (stable), `browser()` from `react-dom` for client-only subtrees.
- **React Compiler** (1.0; `babel-plugin-react-compiler`, Vite plugin or Next's `reactCompiler: true`): when it's on, don't hand-write `useMemo`, `useCallback` or `memo`. The `react-hooks` compiler rules point out code it can't optimise.

## LLM anti-patterns

- **`useEffect` + `setState` to compute derived data** (`setTotal(items.reduce(…))`) or to mirror props. That costs an extra render, briefly shows a stale frame and invites loops. `react-hooks/set-state-in-effect` reports it.
- **`use(fetch(url))`, `use(getData())` or `use(p.then(…))` in a client component.** Each render makes a new promise, so the component suspends forever or keeps flashing its fallback.
- **Lying dependency arrays:** `[]` on an effect that reads props, or `// eslint-disable-next-line react-hooks/exhaustive-deps` to silence a loop instead of fixing its cause.
- **`useMemo`/`useCallback` on everything** "for performance", including cheap expressions and callbacks passed to DOM elements.
- **One big context object** (`{ user, theme, cart, setCart }`) that re-renders every consumer on any change. Split it by how often each value changes, or use a store with selectors.
- **`key={index}` or `key={Math.random()}`** in lists that change. A random key remounts every row on every render.
- **Copying `Card` into `InvoiceCard` and `UserCard`** with a few lines changed, instead of one component with slots.
- **Components defined inside components.** They remount and lose state on every parent render (`react-hooks/static-components`).
- **Version mix-ups:** `forwardRef`, `Context.Provider` or `defaultProps` on function components in new React 19 code. Or `use`, `useActionState` or ref-as-prop in an 18 codebase.

## When not to

- Effects are correct for subscriptions (`useSyncExternalStore` for external stores), focus or scroll management, measuring layout, third-party widgets and analytics. Don't contort those into render logic.
- Index keys are fine for static lists that never reorder and whose rows hold no state.
- Passing a prop through two levels is fine. Don't add context or a store to save one hop.
- Manual memoization is fine where profiling shows it helps, or where a non-compiled library needs a stable reference.
- Don't convert class components, `forwardRef` or `Context.Provider` in an unrelated change.
- Prototypes and one-off demo pages don't need the data-library or composition rules.

## Checks

checks.json: the typescript pack's `eslint` entry (ratchet, `eslint-json`) covers React; add no second entry. Extend the typescript pack's config in place. The hooks plugin goes into the existing TS and JS objects. Client UI gets one layering object, whose globs must not overlap the transport object's:

```js
import reactHooks from "eslint-plugin-react-hooks";   // 7.x: configs.flat.recommended is the flat preset

// TS object and JS object: append to their existing `extends`, and add one rule.
extends: [/* ...existing, */ reactHooks.configs.flat.recommended],
rules: { /* ...existing, */ "react-hooks/exhaustive-deps": "error" },

const TRANSPORT_FORBIDDEN = [/* ...the typescript pack's entries, */ "drizzle-orm", "drizzle-orm/*"];

{
  // Client UI (SPA): no persistence and no server code. Globs disjoint from the transport object's.
  files: ["src/components/**", "src/features/**", "src/hooks/**", "src/pages/**"],
  ignores: ["src/**/*.service.{ts,js}"],   // the prisma pack's services object owns these
  rules: {
    "no-restricted-imports": ["error", { patterns: [{
      group: [...TRANSPORT_FORBIDDEN, "**/server/**"],
      allowTypeImports: true,
      message: "Client UI runs in the browser: call the API, not the server or the database.",
    }] }],
  },
},
```

- `flat.recommended` (eslint-plugin-react-hooks 7.x) contains `rules-of-hooks`, `exhaustive-deps` (warn by default; set to error above) and the compiler rules (`set-state-in-effect`, `static-components`, `purity`, `refs`, `immutability`…). Use `configs.recommended` only with legacy eslintrc. It works on ESLint 9 and 10.
- **Disjoint globs:** `ignores` keeps `*.service.ts` files (e.g. `src/features/billing/billing.service.ts`) out of this object, so each file gets exactly one `no-restricted-imports`, the prisma pack's services rule, whatever the object order.
- **Layering:** a component that imports `../server/billing`, `@/lib/db` or `@prisma/client` fails. `import type` and imports of `@/api/client` pass. Backend transport files (`src/routes/**`) keep the typescript pack's object, so `../server/app` stays legal there. In a Next.js App Router app, components can be server code: the nextjs pack replaces this object.
- Index keys aren't covered by `react-hooks`. `eslint-plugin-react` (`react/no-array-index-key`) and `eslint-plugin-jsx-a11y` declare peer support only up to ESLint 9 (7.37.5, 6.10.2). Add them only on ESLint 9, and only if the project doesn't already have them.
