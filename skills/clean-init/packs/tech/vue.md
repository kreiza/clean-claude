---
id: vue
layer: technology
kind: framework
versions: ">=3.4 <4"
upstream: npm:vue
checked: 2026-12-20
extends: [typescript]
applies: ["**/*.vue", "**/*.ts"]
summary: Vue 3 Composition API with script setup, reactivity loss (props, stores, reactive), computed vs watch, Pinia scope, v-for/v-if and eslint-plugin-vue checks
detect:
  files: ["**/package.json"]
  contains: ['"vue"']
---
## Idioms

- **`<script setup lang="ts">` + Composition API** for new components in a codebase that uses it. Declare props, emits and two-way bindings with types: `defineProps<{…}>()`, `defineEmits<{ pay: [id: string] }>()`, and `defineModel<string>()` (3.4+) instead of a `modelValue` prop plus an `update:modelValue` emit.
- **Props destructuring is version-dependent.**
  - **3.5+:** `const { items = [] } = defineProps<…>()` stays reactive, because the compiler rewrites `items` to `props.items`. Passing it to a function still passes a plain value: write `watch(() => items, …)` and `useTotal(() => items)`.
  - **3.4:** destructuring `defineProps` gives constants. Use `props.items` or `toRefs(props)`.
  - **Every version:** `const { items } = props` (destructuring the props *object*) loses reactivity.
- **Stores:** `const { cart, total } = storeToRefs(useCartStore())` for state and getters. Destructure actions straight from the store. Destructuring the store itself copies values once.
- **`computed` for anything derived; `watch` only for side effects:** fetching when an id changes, writing to `localStorage`, focusing an element. Computed getters are pure and synchronous.

  ```ts
  const { invoices } = defineProps<{ invoices: Invoice[] }>();
  const unpaid = computed(() => invoices.filter((i) => i.status !== "paid"));   // not watch + ref
  ```

- **Composables take `MaybeRefOrGetter<T>` and read it with `toValue()`** (3.3+), so callers can pass a ref, a getter or a plain value.
- **`ref` by default.** `reactive()` breaks when the whole object is reassigned or destructured, and can't hold primitives.
- **`useTemplateRef("input")` and `useId()`** (3.5) for template refs and stable ids for accessibility (`for`/`aria-describedby`), including during SSR.
- **Sharing state, Vue's tools:**
  - `provide`/`inject` with a typed `InjectionKey` for one subtree.
  - A Pinia store for state shared across routes.
  - Pinia Colada, TanStack Vue Query, or in Nuxt `useFetch`/`useAsyncData` for server data.
- **Lists:** `:key` is a stable id. Filter with a `computed` and loop over that. In Vue 3, `v-if` is evaluated **before** `v-for` on the same element, so it can't see the loop variable. A list-wide condition goes on a wrapping `<template v-if>`.
- **Pinia versions:** 3 dropped Vue 2 and `defineStore({ id })`. 4 (July 2026) is ESM-only and needs `@vue/devtools-api` installed alongside it. Store APIs are unchanged.

## LLM anti-patterns

- **Reactivity loss:** `const { count } = useCounterStore()`, `const { items } = props`, `watch(items, …)` with a destructured prop (the compiler warns), spreading a `reactive()` into a new object, `let state = reactive({…}); state = reactive({…})`.
- **`watch` + `ref` to mirror or derive** (`watch(() => props.items, (v) => (total.value = sum(v)), { immediate: true })`). That is a `computed` with extra renders and ordering bugs.
- **Pinia stores for view-only state:** a modal's `isOpen`, one page's form draft, a table's hover row. Stores are singletons that outlive the component, so the stale state is still there on the next visit.
- **`v-if` and `v-for` on the same element**, `:key="index"` on lists that change, or no key.
- **Mutating props** (`props.items.push(x)`, `v-model="props.title"`). Emit an event, use `defineModel`, or copy into local state on purpose.
- **Options API or `defineComponent({ setup() { return {…} } })`** in a `<script setup>` codebase. **Vue 2 idioms:** `Vue.set`, filters, `$listeners`, `.sync`, `beforeDestroy`, `this.$parent`, global event buses for parent–child talk.
- **Async logic in `computed`**, and `watch` with `deep: true` on large objects where a getter on one field would do.
- **`v-html` with user or API content.**

## When not to

- In an Options API codebase, follow the Options API. Don't convert components in an unrelated change.
- Watchers are right for real side effects. `watchEffect` is fine when an effect reads several sources.
- `provide`/`inject` beats both drilling and a store for one deep subtree. State that must survive navigation still belongs in Pinia.
- **Nuxt:** auto-imports, `useState`, `useFetch` and its `server/` directory conventions win over the generic advice here.
- Small widgets embedded in server-rendered pages can stay as a single component with local state.

## Checks

checks.json: the typescript pack's `eslint` entry (ratchet, `eslint-json`) covers Vue; add no second entry. Extend the typescript pack's TS object to `.vue` files. Client UI gets one layering object, whose globs must not overlap the transport object's:

```js
import pluginVue from "eslint-plugin-vue";
import vueA11y from "eslint-plugin-vuejs-accessibility";
import eslintConfigPrettier from "eslint-config-prettier/flat";   // only if Prettier formats the templates

// The typescript pack's TS object, extended:
files: ["**/*.{ts,tsx,mts,cts,vue}"],
extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked,
  pluginVue.configs["flat/recommended"], vueA11y.configs["flat/recommended"], eslintConfigPrettier],
languageOptions: { parserOptions: { projectService: true, parser: tseslint.parser, extraFileExtensions: [".vue"] } },
rules: { /* ...the typescript pack's rules, */ "vue/no-setup-props-reactivity-loss": "error" },

const TRANSPORT_FORBIDDEN = [/* ...the typescript pack's entries, */ "drizzle-orm", "drizzle-orm/*"];

{
  // Client UI: no persistence and no server code. Globs disjoint from the transport object's.
  files: ["src/components/**", "src/views/**", "src/pages/**", "src/composables/**", "src/stores/**"],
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

- `flat/recommended` (eslint-plugin-vue 10) brings `no-use-v-if-with-v-for`, `require-v-for-key`, `no-mutating-props` and `no-side-effects-in-computed-properties`. Its formatting rules (`max-attributes-per-line`…) conflict with Prettier, and `eslint-config-prettier/flat` (last in `extends`) turns them off. With ESLint Stylistic, or no formatter, leave it out. `no-setup-props-reactivity-loss` isn't in any preset. It flags `const { x } = props` but not 3.5 `defineProps` destructuring.
- tsconfig `include` must list `src/**/*.vue` for `projectService` to type-check SFCs.
- **Disjoint globs:** `ignores` keeps `*.service.ts` files out of this object, so they get only the prisma pack's services rule, whatever the object order.
- **Layering:** a component, store or composable that imports `@/server/…`, a DB client or an ORM fails; `import type` passes.
- `tsc` can't read `.vue` files, so replace the typescript pack's `tsc` entry with vue-tsc. It is **plain** (wire it only if it passes today):

```json
{ "name": "vue-tsc", "cmd": ["npx", "vue-tsc", "--noEmit"] }
```
