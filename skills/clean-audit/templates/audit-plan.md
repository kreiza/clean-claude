# Audit: <project> (<YYYY-MM-DD>)

> Written by `clean-audit`. No code was changed. To carry out this plan, use superpowers' executing skills if present, otherwise `clean-work`, one step at a time. Steps marked `Sensitive:` go through `clean-safeguard` first.

## Summary

- **Scope:** <areas reviewed, e.g. `app/billing/`, `app/users/`>, and what was skipped.
- **Checks:** `run-checks` result, and the known findings in baselines (`<n>` entries across `<baseline files>`).
- **Top problems:** 2–4 lines, the biggest payoff first.
- **Findings:** <n> total: <n> layering, <n> idiom, <n> duplication, …
- **Deferred:** findings no step addresses, each with the reason (e.g. `F2: needs a product decision`).

## Findings

Category is one of `layering`, `idiom`, `duplication`, `over-abstraction`, `under-abstraction`, `comments`, `dead-code`, `safety`.

| id | category | location | evidence | suggested fix |
|---|---|---|---|---|
| F1 | layering | `app/routers/billing.py:42` | `session.execute(select(Invoice)...)` and the balance check in the route | Move the query to `InvoiceRepository` and the rule to `BillingService` |
| F2 | idiom | `app/db.py:8` | Module-global `session = SessionLocal()` shared by every request | Per-request session via `Depends(get_session)` |

## Plan

Steps are ranked by payoff vs risk, highest payoff for the lowest risk first. Each one is behaviour-preserving and small enough for one review.

### Step 1: Pin current refund behaviour with characterisation tests

- **Findings:** F1
- **Risk:** low (adds tests only)
- **Sensitive:** none (test files only)
- **Tests first:** this step adds them

**Changes:**
- [ ] Add `tests/test_refunds_characterisation.py`, covering the current responses of `POST /invoices/{id}/refunds` for full, partial and over-refund requests, as they behave today
- [ ] Run the tests and confirm they pass against unchanged code

**Verify:**
- [ ] `<test command>` passes
- [ ] `node .clean-claude/bin/cli.mjs run-checks` exits 0

**Baseline entries removed:** none

### Step 2: Move refund query and rules out of the billing router

- **Findings:** F1
- **Risk:** medium (moves money logic; covered by the Step 1 tests)
- **Sensitive:** billing (run `clean-safeguard` before this step)
- **Tests first:** Step 1

**Changes:**
- [ ] Add `InvoiceRepository.get_for_update` in `app/repositories/invoices.py`
- [ ] Add `BillingService.refund` in `app/services/billing.py` with the balance rule
- [ ] Reduce the route to parse → `billing.refund(...)` → `RefundRead`

**Verify:**
- [ ] Step 1 tests pass unchanged
- [ ] `node .clean-claude/bin/cli.mjs run-checks` exits 0

**Baseline entries removed:** none in a ratchet baseline; delete `app.routers.billing -> app.db` from import-linter `ignored_imports` (`ignore_imports` before import-linter 2.18)

### Step N: Shrink the baselines

- **Findings:** all fixed above
- **Risk:** low
- **Sensitive:** none
- **Tests first:** n/a

**Changes:**
- [ ] For each ratchet check in `.clean-claude/checks.json`, run `node .clean-claude/bin/cli.mjs ratchet --baseline <baseline> [--format <format>] [--report <report>] --update -- <cmd...>` with the values from its entry
- [ ] Delete the native-baseline entries the plan fixed (e.g. import-linter `ignored_imports` lines)

**Verify:**
- [ ] `node .clean-claude/bin/cli.mjs run-checks` exits 0, and the baselines are smaller than at the start of the audit

**Baseline entries removed:** every entry listed in the steps above
