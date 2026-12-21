---
id: rust
layer: technology
kind: language
versions: ">=1.85"
upstream: endoflife:rust
checked: 2026-12-20
applies: ["**/*.rs"]
summary: Errors instead of unwrap, ownership instead of clone and Rc<RefCell>, thiserror vs anyhow, plain traits and documented unsafe for edition-2024 Rust, with clippy lint levels in Cargo.toml and rustfmt
detect:
  files: ["**/Cargo.toml"]
---
## Idioms

- **Write to the crate's edition and `rust-version`.** Read `edition` and `rust-version` in `Cargo.toml` (or `[workspace.package]`) and `rust-toolchain.toml` first:

  | Since | Worth using |
  |---|---|
  | 1.70 | `std::sync::OnceLock` instead of `once_cell::sync::OnceCell` |
  | 1.75 | `async fn` in traits (no `async-trait` crate unless you need `dyn Trait`) |
  | 1.80 | `std::sync::LazyLock` instead of `lazy_static!` and `once_cell::sync::Lazy` |
  | 1.81 | `#[expect(lint, reason = "...")]`, which warns once the lint no longer fires |
  | 1.85 | edition 2024, async closures (`async \|x\| ...`) |
  | 1.88 | `if let Some(x) = a && x > 0 && let Ok(y) = b` (let chains, edition 2024 only) |
  | 1.95 | `if let` guards on match arms |
  | 1.100 | the never type `!` in type positions |

  Edition 2024 changes: `unsafe extern` blocks, `#[unsafe(no_mangle)]`, an explicit `unsafe {}` inside `unsafe fn` (`unsafe_op_in_unsafe_fn` warns), no references to `static mut`, and `if let` temporaries dropped before `else`. Migrate with `cargo fix --edition`, not by hand.
- **Fallible paths return `Result` and use `?`.**
  - Libraries define their errors with `thiserror`: an enum per module or crate, `#[error("invoice {0} not found")]`, and `#[from]` only where the conversion is unambiguous.
  - Binaries and app glue use `anyhow::Result` with `.context("reading config")` / `.with_context(|| format!(...))` at each boundary.
  - `main` returns `anyhow::Result<()>`.
- **`expect` states the invariant**, not the failure: `.expect("regex literal is valid")`. Use it only where a panic means a bug in this code, never for input, I/O or configuration.
- **Borrow first, own when needed.** Parameters take `&str`, `&[T]`, `&Path` or `impl AsRef<Path>`, not `&String`, `&Vec<T>` or an owned `String` the function only reads. Return owned values. Take ownership (`fn new(name: String)`) when the callee stores it.
- **Shape ownership instead of sharing it:**
  - one owner, with `&mut` passed down;
  - indices or ids into a `Vec`/`HashMap` (an arena) for graphs;
  - channels (`mpsc`, `tokio::sync::mpsc`) between tasks;
  - `Arc<T>` for immutable shared data.

  `Arc<Mutex<T>>` is for state that really is shared and mutated across threads. A std `Mutex` guard must not be held across `.await`; scope it, or use `tokio::sync::Mutex` only when the guard has to cross an `.await`.
- **Concrete types first, then generics, then `dyn`.** Add a trait when a second implementation exists or a test needs a fake at a real boundary (clock, HTTP client, store). Prefer `impl Trait` arguments and a few bounds over trait hierarchies; use `Box<dyn Trait>` for heterogeneous collections and plugin points.
- **`unsafe` is small and argued.** Every `unsafe` block gets a `// SAFETY:` comment that names the invariant and why it holds here, and every `pub unsafe fn` a `# Safety` doc section. Wrap it in a safe API so the unsafety stays in one module.
- **Silence lints with a reason:** `#[expect(clippy::too_many_arguments, reason = "mirrors the C API")]`. Never a bare `#[allow]`, and never a crate-wide `#![allow(clippy::all)]`.

## LLM anti-patterns

- **`.unwrap()` in library and request paths:** on parsed input, file reads, env vars and database results. Also `expect("failed")` messages that state nothing, and `panic!` for an error the caller could handle.
- **Stringly-typed errors:**
  - `Result<T, String>`, `map_err(|e| e.to_string())` and `Box<dyn Error>` in a library's public API;
  - `anyhow` in a library, which leaves callers unable to match on causes;
  - one giant `Error` enum with a variant per dependency, each wrapped with `#[from]`.
- **`.clone()` to silence the borrow checker:** cloning a `Vec` or `String` per loop iteration, `self.items.clone().iter()`, `.to_string()` on every `&str` argument, or cloning a struct to call a `&self` method. Restructure borrows: shorter scopes, `iter()` instead of `into_iter()`, split structs or `std::mem::take`.
- **`Rc<RefCell<T>>` / `Arc<Mutex<T>>` everywhere:** ported OOP object graphs with parent pointers, `Arc<Mutex<Vec<_>>>` where a channel or one owner fits, and runtime `BorrowMutError` panics as a result.
- **Over-generic trait soup:** `trait Repository<T, ID, E>` with one implementation, generic parameters with five bounds repeated on every impl, builder traits, `Box<dyn Fn>` fields where a closure argument or an enum would do.
- **`unsafe` without a `SAFETY` comment**, `unsafe` for speed with no benchmark, `std::mem::transmute` for casts that `from_ne_bytes`/`as`/`bytemuck` cover, and `static mut` globals.
- **Blocking inside async:** `std::thread::sleep`, `std::fs` or a sync DB client inside a Tokio task. Use the async API or `tokio::task::spawn_blocking`.
- **Outdated crates and idioms:** `lazy_static!`, `#[async_trait]` on traits used only generically, `extern crate`, `try!`, `failure`/`error-chain`, `println!` for logging in libraries (`tracing` or `log`).

## When not to

- `unwrap()` is fine in tests, examples, build scripts and benches. Panicking on a poisoned `Mutex` is fine too, since another thread already panicked: write `lock().expect("lock poisoned")`, which the `unwrap_used` deny below accepts.
- `.clone()` is right for cheap handles (`Arc`, `Rc`, `Bytes`), for small `Copy`-like structs, at startup, and wherever restructuring would cost more clarity than the clone costs time.
- `Arc<Mutex<T>>` (or `RwLock`) is the normal shape for shared app state (`axum::extract::State`, a connection-level cache).
- Binaries may use `thiserror` for domain errors they `match` on; libraries never expose `anyhow`.
- FFI, `no_std` and measured hot loops need `unsafe`. Keep it there, documented.
- On an older edition or `rust-version`, keep its idioms: no let chains before edition 2024, no `#[expect]` below 1.81.

## Checks

**clippy, plain** (`cargo clippy --workspace --all-targets -- -D warnings`), with lint levels in `Cargo.toml`. The `[lints]` table is clippy's native baseline: a crate with a backlog relaxes the lints it still violates, and you tighten the table as the backlog is fixed.

```toml
# Cargo.toml (workspace root); each member adds `[lints] workspace = true`
[workspace.lints.clippy]
unwrap_used = "deny"                     # .expect("invariant") is the explicit form
undocumented_unsafe_blocks = "deny"      # every unsafe block needs a // SAFETY: comment
allow_attributes_without_reason = "deny" # #[allow(x, reason = "...")], better #[expect]
clone_on_ref_ptr = "warn"                # Arc::clone(&a), not a.clone()
redundant_clone = "warn"
dbg_macro = "warn"
todo = "warn"
```

```toml
# clippy.toml
allow-unwrap-in-tests = true
```

```json
{ "name": "clippy", "cmd": ["cargo", "clippy", "--workspace", "--all-targets", "--", "-D", "warnings"] }
```

- `-D warnings` turns the `warn` levels into errors too.
- These lints are all off by default: `unwrap_used`, `undocumented_unsafe_blocks` and `clone_on_ref_ptr` are in `restriction`, `redundant_clone` in `nursery`.
- Without `clippy.toml`, `unwrap_used` also fires inside `#[cfg(test)]` under `--all-targets`.
- In a single-package repo, use `[lints.clippy]` in the package's own `Cargo.toml`.
- **A crate with existing violations** can't keep `workspace = true` and override one lint: Cargo rejects the manifest with "cannot override `workspace.lints` in `lints`". Give that crate its own `[lints.clippy]` table, a copy of the workspace one with the backlog lints at `"allow"` and a comment with the count. Go back to `workspace = true` when the backlog is fixed. Other crates keep failing on new violations.
- **For a backlog in a few modules**, put `#![expect(clippy::unwrap_used, reason = "backlog")]` at the top of each module instead. Once its last violation is fixed, `unfulfilled_lint_expectations` fails the build, so the expectation can't outlive the backlog.
- When adding a group, give it a lower priority (`pedantic = { level = "warn", priority = -1 }`). Otherwise clippy's deny-by-default `lint_groups_priority` fails the build as soon as one lint in the table overrides the group.

**Layering:** clippy has no layering lint. Enforce it with workspace crates: the domain or service crate doesn't list `axum`, `actix-web` or `sqlx` in its `[dependencies]`, so Cargo's dependency graph is the check: a stray `use axum::...` fails to compile with E0432 (unresolved import), and a path like `axum::Router::new()` with E0433. In a single crate, layering is review only.

**rustfmt, plain:** `{ "name": "rustfmt", "cmd": ["cargo", "fmt", "--check"] }`. At a virtual workspace root it checks every member, and it reads `rustfmt.toml` if the project has one.
