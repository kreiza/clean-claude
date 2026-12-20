---
id: billing
layer: area
summary: Review brief for code that moves, stores or computes money
detect:
  paths: ["**/billing/**", "**/*billing*", "**/payment*", "**/invoice*", "**/stripe*"]
---
## Review brief

Review every change under these paths against this list. Treat a "no" as a blocking finding unless the project profile records an exception.

- **Money type.**
  - Amounts are `Decimal` or integer minor units (cents), never `float`.
  - This holds in models, schemas, DB columns, function signatures, and arithmetic like `amount * 1.0`.
  - Every amount travels with its currency. No bare `amount: Decimal` crossing a function boundary.
  - Totals over mixed currencies are an error, not a sum.
- **Rounding is explicit and happens once.**
  - The rounding mode is named, and amounts are quantized to the currency's exponent (`amount.quantize(Decimal(1).scaleb(-exponent), ROUND_HALF_EVEN)` or the project's rule).
  - Minor-unit conversion uses the currency's ISO 4217 exponent (JPY 0, USD 2, KWD 3), never a hard-coded `100`.
  - Unit prices and tax rates may carry more precision. Round when the amount is settled.
  - It's applied at a defined point (per line or per invoice, as the business decides), not in each intermediate step.
  - Allocation (splitting €10 three ways) distributes the remainder deterministically.
- **Idempotency.**
  - Charge, refund and payout calls carry an idempotency key, passed to the provider (Stripe `idempotency_key`) and stored under a DB `UNIQUE` constraint.
  - Webhook handlers dedupe on the provider's event id.
  - Dedupe means an `INSERT` of the key or event id under a unique constraint, in the same transaction as the side effect. Not check-then-insert.
  - A replay returns the original result.
  - A key reused with a different payload is rejected. Store a request fingerprint (a hash of the canonical request) with the key.
- **Webhooks are verified.**
  - The signature is checked against the raw request body with the provider SDK (`stripe.Webhook.construct_event`) before parsing, with timestamp tolerance.
  - The webhook secret comes from settings.
  - Unverified payloads are rejected with 400, never processed.
  - Webhooks arrive out of order and concurrently.
    - Guard on the current state (`succeeded` never goes back to `pending`).
    - Re-fetch the object from the provider API rather than trusting the payload's status.
- **The ledger is append-only.**
  - Ledger and journal entries are never `UPDATE`d or `DELETE`d.
  - Corrections are new reversing entries.
  - Payment, intent and refund rows change only along allowed edges:
    - `pending` → `requires_action` | `succeeded` | `failed`
    - `requires_action` → `succeeded` | `failed`
    - `succeeded` → `refunded` | `disputed`
  - Each transition is enforced in one place and audited.
  - Balances are derived from entries, or cached with a reconciliation path.
- **Transactions wrap balance changes.**
  - Reading a balance, checking it and writing the movement happen in one transaction, with `SELECT ... FOR UPDATE` or an atomic `UPDATE ... SET balance = balance + :x`.
  - The provider call and the DB write have a defined order and a recovery path, such as a pending row before the call, finalised after.
- **Audit log for every money movement.**
  - Each entry records who or what initiated it, the amount, the currency, before and after state, the correlation and idempotency id, and a timestamp.
  - Audit records go to an append-only store, not only to application logs.
- **Retries can't double-charge.**
  - Every retry path (client retry, queue redelivery, HTTP timeout after the provider succeeded) is traced to the idempotency key or unique constraint that stops it.
  - A timeout is "unknown", not "failed". Reconcile before retrying with a new key.
- **Asynchronous outcomes.** `succeeded` isn't always final.
  - 3DS returns `requires_action`.
  - SEPA and ACH payments settle, or fail, days later.
  - Disputes and chargebacks are money movements, with ledger entries and audit records.
- **No silent clamping.** Overpayment, negative amounts or a currency mismatch raise domain errors. They don't get "fixed" (`amount = total - paid`) and continue.
- **No card data or bank numbers** in logs, errors or the DB beyond the provider's tokens and last-4.
- **Tests** cover rounding edges, duplicate webhook delivery, concurrent payments on one invoice, and refunds that exceed the paid amount.

## Sensitive paths

Init proposes these defaults. The project confirms or edits them in its safeguards.

- `**/billing/**`
- `**/*billing*`
- `**/payment*`
- `**/invoice*`
- `**/stripe*`
