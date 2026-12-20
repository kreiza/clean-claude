---
id: library-sdk
layer: domain
summary: Public API stability, semver, dependency weight and host-friendly behaviour for libraries and SDKs other code imports
---
## Priorities

- **The public API is a contract, and it is small.**
  - Know exactly what is public: the package's exports, `__all__`, `pub` items, exported identifiers, the `exports` map, public types in signatures. Anything reachable from it is API, including the types of fields and the exceptions raised.
  - New code is private (`_name`, `internal/`, `pub(crate)`, `internal`, not in the barrel file) until a caller outside the package needs it. Making something public later is cheap; taking it back is a major release.
  - Return concrete types and accept the narrowest input that works. A public interface, abstract base class or trait that users implement can't gain a required method without breaking them.
- **Semver discipline.** Major for any incompatible change, minor for additions and deprecations, patch for fixes. Incompatible includes things that still compile:
  - a renamed or removed symbol, parameter, keyword argument, field, enum member or error type;
  - a changed default, return shape, raised error, ordering or side effect;
  - a raised minimum language/runtime version or a new required peer dependency (treat as major unless the project's policy says otherwise);
  - a new required method on something users implement.
- **Add, don't change or remove.** Evolve by adding: a new function beside the old one (the old one delegates), an optional parameter with a default that keeps old behaviour, an options/config object for future knobs, an opt-in flag for new behaviour.
  - Deprecate before removing: at least one minor release that warns (the language's deprecation mechanism: `DeprecationWarning`, `#[deprecated]`, `@Deprecated`/`[Obsolete]`, `// Deprecated:` doc comment) and names the replacement. Remove in the next major.
  - A breaking change shipped by accident in a minor is fixed by a new minor that restores compatibility, not by re-tagging.
- **Minimal dependencies, loose ranges.**
  - Every runtime dependency becomes every user's dependency, and its conflicts become theirs. A helper you can write in 20 lines doesn't justify a package.
  - Declare compatible ranges (`>=2.1,<3`, `^2.1`), not exact pins. Pins in a library cause resolver conflicts downstream. Lock files are for the library's own CI, not for consumers.
  - Optional integrations go behind extras, features or separate packages (`pip install lib[s3]`, Cargo features, a `lib-s3` package), imported lazily.
- **The host application owns process-wide state.** A library never:
  - configures logging (no `basicConfig`, root-logger handlers, global log level, or installing a global `tracing`/`log` subscriber); it logs to its own named logger and lets the app route it;
  - reads environment variables or config files on import, or at all unless documented as a fallback after explicit arguments;
  - sets global state: signal handlers, `sys.exit`/`process.exit`/`os.Exit`, `panic` for recoverable errors, the global HTTP client, locale, random seed, monkey-patches, warning filters;
  - does work on import (network calls, file writes, thread starts). Construction is explicit: a client object the caller creates, configures and closes.
- **Documented, typed errors.** Each public call documents what it raises or returns as error. Errors are library-specific types (one base error, a few subclasses or variants), so callers can catch the library without catching everything. Underlying causes are chained (`raise ... from`, `%w`, `source()`, `cause`), not stringified.
- **Check compatibility mechanically** where the ecosystem has a tool, comparing against the last release: `cargo semver-checks` (Rust), API Extractor reports (TypeScript), japicmp (Java), `apidiff` (Go), `griffe check` (Python). Use the one the project has; propose one when none is set up.
- **Ship types and docs with the API.** Type hints with `py.typed`, `.d.ts`, doc comments on every public item, a changelog entry for every user-visible change, and examples that are run as tests (doctests, example tests) so they don't rot.

## Relax

- **App-style layering.** No transport → service → repository split, no `controllers/`, `services/`, `repositories/` folders. Organise by the concepts users see; keep internals behind the public module.
- **DI frameworks and containers.** A library takes its collaborators as constructor arguments with sensible defaults (an HTTP client, a clock, a transport). It never brings a container the host would have to adopt.
- **Config objects for the app.** No typed settings loaded from the environment at startup; that is the host's job. Accept explicit parameters.
- **Internal code is not API.** Inside the private boundary, refactor freely; compatibility rules apply only to what is exported. Don't add deprecation shims for private helpers.
- **Pre-1.0** (`0.y.z`) may break in minors if the project says so. Still record each break in the changelog.

## LLM anti-patterns

- **Exporting internals.** Adding a helper to the package root, the barrel `index.ts`, `__init__.py` or `pub use` "for convenience". Making a struct's fields public instead of adding a method. Each one is a permanent commitment.
- **A heavy dependency for one helper:** a date, retry, HTTP or utility framework pulled in to format one value or retry one call. Or an exact pin (`requests==2.32.3`) in the library's metadata.
- **Breaking renames as "cleanup".** Renaming a public function, parameter, keyword or option, reordering positional parameters, or changing a default, with no deprecated alias and no major bump. Changing a public function's signature to add a required argument.
- **Library code acting like an app:** `logging.basicConfig()` or a global subscriber in library code, `print` for diagnostics, reading `os.environ["API_KEY"]` inside a client, calling `exit` on error, a module-level client created on import.
- **Catch-all error handling** that turns every failure into one generic error or `None`, or leaks the underlying library's exceptions as the documented contract.
- **Adding a required method to a public interface/trait/ABC** that users implement, instead of a new optional interface checked at runtime or a default implementation.
- **Bumping the minimum runtime** (Python, Node, MSRV, target framework) in a minor release, without a stated support policy, because a new syntax was convenient.
