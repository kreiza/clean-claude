---
id: migrations
layer: area
summary: Review brief for schema and data migrations, covering reversibility, data safety, locking and deploy order
detect:
  paths: ["**/alembic/**", "**/migrations/**"]
---
## Review brief

Review every migration file and every model change that should have produced one.

- **Downgrade path.**
  - `downgrade()` really reverses `upgrade()`.
  - If it can't (dropped data, lossy type change), it raises with a comment saying why, and the PR says so.
  - A `pass` downgrade is a finding.
- **No data loss without an explicit backfill.**
  - Dropping or renaming a column or table, narrowing a type, or adding `NOT NULL` to a populated column needs a backfill step and a stated plan for existing rows.
  - Autogenerate renders a rename as drop + add, which loses the data. Use `op.alter_column(..., new_column_name=...)`.
- **Autogenerate output was reviewed, not committed raw.** Check for:
  - spurious drops (models not imported into the metadata),
  - missing server defaults,
  - unnamed constraints,
  - enum and type changes it can't see.
- **Lock impact on large tables.**
  - Indexes are created with `CREATE INDEX CONCURRENTLY` (Alembic: `postgresql_concurrently=True` inside `with op.get_context().autocommit_block():`).
  - `NOT NULL` is staged: add the column nullable, backfill in batches, add `CHECK (...) NOT VALID`, `VALIDATE CONSTRAINT`, then `SET NOT NULL`.
  - FKs are added `NOT VALID` and validated separately.
  - Type changes that rewrite the table are called out.
  - A `lock_timeout` is set for DDL on hot tables.
- **Data migrations are separate from schema migrations.**
  - Backfills are batched, idempotent (safe to re-run) and don't import application models. Use `op.execute` / table stubs, because the models will change later.
  - Large backfills run as a job, not inside the deploy transaction.
- **Schema and code deploy order.** For each change, state which ships first.
  - *Expand* (add nullable columns or tables, new indexes) ships before the code that uses it.
  - *Contract* (drop columns, add constraints old code would violate) ships after no running code depends on the old shape.
  - Mid-rollout, old and new code both run against the new schema.
- **One head.** No branched Alembic history. The new revision's `down_revision` is the current head.
- **Defaults and constraints are server-side** (`server_default`, named `UNIQUE`/`CHECK`/FK), not only in the ORM.
- **Applied migrations are never edited.** Fix forward with a new revision.

## Sensitive paths

Init proposes these defaults. The project confirms or edits them in its safeguards.

- `**/alembic/**`
- `**/migrations/**`
