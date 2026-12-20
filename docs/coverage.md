# Coverage and freshness

## Coverage

37 packs ship today. Technologies with no pack, or with a version outside a pack's range, go through `clean-research`. Ratchet checks read three output formats: plain lines, SARIF and ESLint JSON. Outdated tech packs are flagged by the weekly check described in [Keeping packs current](#keeping-packs-current).

| Layer | Packs |
|---|---|
| Universal | `principles` |
| Domain | `backend-service`, `cli-tool`, `data-pipeline`, `frontend-app`, `game`, `library-sdk`, `systems-embedded` |
| Area | `auth`, `billing`, `deploy`, `migrations`, `personal-data` |

Technology packs, with the versions each covers:

| Pack | Versions |
|---|---|
| `python` | >=3.10 |
| `typescript` | >=5.0 <8 |
| `go` | >=1.22 |
| `java` | >=17 |
| `kotlin` | >=2.0 <3 |
| `rust` | >=1.85 |
| `csharp` | .NET >=8 <12 |
| `fastapi` | >=0.100 <1.0 |
| `django` | >=5.2 <7 |
| `flask` | >=3.0 <4 |
| `express` | >=4.17 <6 |
| `nestjs` | >=10.0 <13 |
| `spring-boot` | 3.x \|\| 4.x |
| `aspnet-core` | >=8 <12 |
| `go-http` | >=5 <6 |
| `react` | >=18.2 <20 |
| `nextjs` | >=15.0 <17 |
| `vue` | >=3.4 <4 |
| `sqlalchemy` | >=2.0 <3.0 |
| `pydantic` | >=2.0 <3.0 |
| `prisma` | >=6.0 <8 |
| `jpa-hibernate` | 6.x \|\| 7.x |
| `ef-core` | >=8 <12 |
| `postgresql` | >=13 |

## Keeping packs current

Every technology pack records `upstream` (the registry or endoflife.date entry that tracks its releases) and `checked` (the date someone last verified it against the upstream docs). `npm run check-freshness` looks up the latest stable release of each and prints one line per pack:

- `OK`: the pack's `versions` covers the latest release and `checked` is under 180 days old.
- `OUTDATED`: the latest stable release is outside `versions`.
- `STALE`: `checked` is older than 180 days (`--max-age <days>` to change).
- `ERROR`: the registry lookup failed.

A weekly GitHub Action (`.github/workflows/pack-freshness.yml`) runs the same check and keeps one open issue labelled `pack-freshness` listing the OUTDATED and STALE packs, plus any packs whose registry lookup failed (ERROR) in the same run. When lookups fail but nothing is OUTDATED or STALE, or the check crashes, the run fails without opening an issue.

To refresh a pack:

1. Re-verify it against the official docs and release notes for the current stable release.
2. Update the content and `versions`. Don't just widen the range: check that the idioms still hold for the new release.
3. Bump `checked` to today, then run `npm run check-packs`, `npm test` and `npm run check-freshness`.
