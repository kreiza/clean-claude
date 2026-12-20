---
id: data-pipeline
layer: domain
summary: Reproducible, idempotent batch and orchestrated pipelines, boundary schema checks, notebooks kept out of production and vectorised transforms
detect:
  files: ["**/pyproject.toml", "**/requirements*.txt", "**/requirements/*.txt", "**/dbt_project.yml"]
  contains: [airflow, dagster, '"prefect"', '"prefect>', '"prefect<', '"prefect=', '"prefect~', '"prefect[', '"prefect;', '"prefect >', '"prefect <', '"prefect ~', "prefect =", pyspark, "dbt-", "name:"]
  paths: ["**/*.ipynb", "**/dags/**"]
---
## Priorities

- **Reproducible runs.** The same inputs and code give the same output.
  - Inputs are pinned: a partition, a snapshot or a version (`ds=2026-12-01`, a table snapshot id, an object version), not "whatever is in the bucket now". Library versions are locked.
  - Transforms are deterministic: no `now()`, `today()` or unseeded randomness inside the logic. The run's logical date or data interval comes in as a parameter from the orchestrator (Airflow `data_interval_start`, Dagster partition key, a CLI argument).
  - Sort before anything order-dependent (dedupe "keep first", window functions, writing files that are diffed).
- **Idempotent tasks.** A task can be retried or backfilled and the target ends up the same.
  - Write by overwriting the partition the run owns, or `MERGE`/upsert on a unique key (dbt incremental with `unique_key`, `INSERT OVERWRITE`, Delta/Iceberg `MERGE`). A plain `INSERT`/append re-run duplicates rows.
  - Write to a temporary location and swap or commit atomically, so a failed run leaves no half-written partition that downstream reads.
  - Late-arriving data: incremental runs reprocess a lookback window (the last N days or partitions), not only rows newer than the target's maximum timestamp, and the window is sized to how late the source really delivers.
  - Side effects outside the warehouse (emails, API calls, file drops) are keyed on the run and partition so a retry doesn't repeat them.
- **Schema validation at the boundaries.** Check types, nullability, uniqueness, allowed values and row counts where data enters (sources, files, APIs) and where it leaves (published tables). Use the project's tool: dbt tests and contracts, Great Expectations, pandera, Spark schemas. Fail the run on contract breaks; don't coerce silently.
  - Read files with an explicit schema or dtypes, not inference. Inference picks a different type when one file has a blank column.
- **Published tables are contracts; evolve them deliberately.** Additive changes (a new nullable column) are safe. Renames, drops and type changes break consumers: publish a versioned table or view (`orders_v2`, or a view that keeps the old shape) and give consumers a migration window before removing the old one.
  - Set dbt incremental `on_schema_change` deliberately (`fail` or `append_new_columns` for published models). The default `ignore` silently leaves new columns out of the target, and no mode backfills old rows.
  - Detect upstream drift: schema tests or contracts on sources that fail on a removed, renamed or retyped column, not a downstream null.
  - Where a schema registry is used (Avro, Protobuf, JSON Schema on Kafka), keep its compatibility mode (`BACKWARD` default, `FULL`, `*_TRANSITIVE`) and don't lower it to `NONE` to get a change through.
- **Notebooks stay out of production paths.** Notebooks are for exploration and reports. Logic that a scheduled pipeline runs lives in importable modules or SQL models with tests; the notebook imports it. No orchestrator task that runs a notebook as the transform unless the project has chosen that (papermill, Databricks jobs) and tests the code it calls.
- **Vectorised over row loops.** Column operations, joins, group-bys and window functions in the engine (SQL, pandas, Polars, Spark). Push filters and projections down to the source. A Python loop over rows is the exception and needs a reason.
- **Orchestrator files stay light.** DAG or job definition files do no database access, network calls or heavy imports at the top level; the scheduler parses them constantly. Work happens inside tasks. Large data moves through storage, with only references (paths, table names) passed between tasks.
- **Config and secrets from the environment or the orchestrator's connections**, never in code, notebooks or committed profiles.
- **Observable data, not only observable jobs.** Log row counts in and out, rejected rows and freshness per task. A task that "succeeded" with zero rows is usually a failure.

## Relax

- **No OOP class hierarchies for transforms.** `BaseTransformer` → `CleanTransformer` → `CustomerCleanTransformer` hides a three-line function. Transforms are functions from dataframe/table to dataframe/table, or SQL models.
- **No repository pattern over dataframes or warehouse tables.** The query, the dbt `ref()` or the reader function is the data access. No `CustomerRepository.get_all()` returning a dataframe.
- **No DI containers or service layers.** The orchestrator wires tasks; config comes in as parameters.
- **DRY across models is secondary to readable SQL.** Two models with similar CTEs are fine; reach for macros when the logic really is shared and changes together.
- **One-off analysis** in a notebook needn't meet production rules, as long as nothing scheduled depends on it.

## LLM anti-patterns

- **Logic only in notebooks.** The fix lands in `analysis.ipynb` cell 14 and the scheduled job runs stale code, or a job runs the notebook top to bottom with hidden state from out-of-order cells.
- **`iterrows` / `apply(axis=1)` loops** to compute a column or call a lookup per row. `iterrows` also upcasts mixed dtypes (each row becomes one Series, so ints in a frame with floats come back as floats). Use vectorised expressions, `merge`, `np.where`/`case when`, or `itertuples` if a loop is truly needed.
- **Silent `dropna`, `fillna(0)`, `errors="coerce"` or `drop_duplicates()`** to make an error go away. Rows disappear with no count, and bad upstream data passes as valid. Filter explicitly, count what was dropped and why, and fail above a threshold.
- **Hard-coded paths and credentials:** `/Users/.../data.csv`, `s3://prod-bucket/...` in code, passwords in connection strings, notebooks with tokens in outputs.
- **Append-only writes on re-runnable tasks**, so every retry or backfill duplicates data. Or `datetime.now()` choosing the partition, so a backfill writes to today.
- **Loading everything into memory:** `pd.read_csv` of the whole history, `collect()` / `toPandas()` on a large Spark dataframe, `SELECT *` to filter in Python.
- **Renaming or retyping a published column as a refactor** (`cust_id` → `customer_id`, `amount` from `int` to `decimal`) with no versioned table or view, breaking every dashboard and downstream job.
- **Schema by inference** at the source and `astype` scattered later; joins on columns of mismatched types that silently match nothing.
- **Changing an incremental model's logic without a full refresh plan**, leaving old and new rows computed differently.
