---
id: frontend-app
layer: domain
applies: ["**/*.tsx", "**/*.jsx", "**/*.vue", "**/*.css"]
summary: State placement, server state, accessibility and design-system reuse for browser UI apps
detect:
  paths: ["**/components/**", "**/pages/**", "**/app/**/page.*", "**/*.vue"]
---
## Priorities

- **State lives in its lowest common owner.** Keep it in the component that uses it. Lift it to the nearest shared parent when a sibling needs it. Make it global only when unrelated screens need it (session, cart, theme). Also keep state in the URL (filters, tabs, pagination, selected id), so reload, back and share links work.
  - *When not to:* ephemeral UI state (an open dropdown, a hover, a half-typed draft) stays out of the URL.
- **Server state goes through a data-fetching layer:** the framework's server rendering or loaders, TanStack Query, SWR, Apollo/urql, Pinia Colada. That layer owns caching, dedupe, retries, races and invalidation after mutations. Components don't keep their own copies of server data in local or global state.
  - *When not to:* an app with one or two fetches doesn't need a data library. One small fetch hook with cleanup is enough.
- **Accessibility is part of "done".**
  - **Native elements first:** `<button>` for actions, `<a href>` for navigation, `<label for>` (or a wrapping `<label>`) on every input, `<fieldset>`/`<legend>` for groups.
  - **Interactive custom widgets:** the WAI-ARIA pattern's role and keyboard support (Escape closes, arrows move, Enter and Space activate).
  - **Focus management:** move focus into a dialog, trap it there, and return it to the trigger on close; move focus to new content after a route change or an error.
  - Errors are announced (`aria-describedby`, `aria-live`), not only colored. Images have `alt` (`alt=""` if decorative).
  - *When not to:* never relaxed. Internal tools still need keyboard access and labelled inputs.
- **Design-system reuse map.** Before writing UI, find what exists: the component library (`components/ui/`, a shared package, shadcn/Radix/Headless UI/MUI/Vuetify/PrimeVue), the design tokens (CSS custom properties, the Tailwind theme, a tokens file) and layout primitives. Record the map in the project profile. New UI composes these. A new primitive is added to the shared library, once, with its variants.
  - *When not to:* if no design system exists yet, don't invent a token layer for a first screen. Reuse whatever the second screen would copy, and extract it then.
- **Forms:** validate with the same schema the server uses where possible. Show errors next to the field, keep user input on failure, and never trust client validation alone.
  - *When not to:* if the server isn't TypeScript, don't hand-port its schema. Mirror the few rules that improve UX and let the server's 422 response drive the rest.

## Relax

- **No SOLID ceremony for UI code.** No `IButtonProps` interface hierarchy, `AbstractModal` base component, or service and repository classes around `fetch`. Components, hooks/composables and plain functions are the units.
- **No DI containers** (InversifyJS, tsyringe) in the browser app. Use module imports, props, context or provide/inject, and the test runner's module mocking.
- **No hand-written API clients, repositories or `BaseService<T>` layered over a generated client** or the data library. Call the data layer directly from hooks or composables.
- **Some duplication beats a premature abstraction.** Two similar screens may share nothing until a third shows the real shape. This doesn't apply to primitives (buttons, inputs, modals), which always come from the design system.
- **Unit tests for every presentational component aren't required.** Test behavior (user flows, a11y queries like `getByRole`) where logic lives.

## LLM anti-patterns

- **A new `Button`, `Modal`, `Dropdown` or `Spinner` per feature** (`InvoiceModal.tsx` with its own overlay, focus logic and close button) while `components/ui/dialog` already exists. Each copy differs in focus handling, Escape and styling.
- **Inline styles and magic values that ignore the tokens:** `style={{ color: "#3b82f6", marginTop: 13 }}`, arbitrary Tailwind values (`p-[13px]`, `text-[#333]`) when theme classes exist, new CSS files that redeclare brand colors.
- **`div` soup with click handlers:** `<div onClick>` and `<span @click>` as buttons, with no role, no `tabindex` and no keyboard handler. Icon-only buttons with no accessible name. Placeholder text used as the label.
- **Hand-rolled fetch state** (`loading`, `error`, `data` in every component) and server data copied into a global store, then synced back by hand after mutations.
- **Global state for everything:** form drafts, modal flags and hover state in Redux, Zustand or Pinia. Or the opposite: the same prop drilled through five components.
- **Removed focus outlines** (`outline: none`) with no `:focus-visible` replacement. Modals that don't trap or restore focus.
- **Secrets or private API keys in the frontend bundle** and auth decisions made only in the UI.
