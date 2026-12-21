# Project profile

Written by `clean-init`, approved by the team, and kept current by `clean-work` after each change. This file beats every pack: where it differs from a pack, follow this file. Keep it short; agents read it before every change.

## Domains and paths

<!-- Each domain pack that applies and the paths it covers. -->
| Domain | Paths |
|---|---|
| `backend-service` | `<app>/**` |

## Packs

<!-- Every pack in .housekeeper/packs/, with the version range it covers and the project's actual version. Load only the packs relevant to the paths you touch. -->
| Pack | Pack `versions` | Project version | Applies to |
|---|---|---|---|
| `principles` | n/a | n/a | everywhere |
| `python` | `3.x` | `3.12` | `**/*.py` |
| `fastapi` | `>=0.100 <1.0` | `0.115.6` | `<app>/routers/**`, `<app>/deps.py` |

## Layers

<!-- What the code actually does today, from reading it. Path, responsibility, allowed imports. -->
| Layer | Path | Holds | May import |
|---|---|---|---|
| transport | `<app>/routers/` | parsing, one service call, response schema | services, schemas, deps |
| service | `<app>/services/` | business rules, transaction boundary | repositories, models, schemas |
| repository | `<app>/repositories/` | queries | models |

## Conventions (project overrides)

<!-- Only where the project differs from a pack, or a choice no pack makes. Name the pack rule it overrides. -->
- `<convention>` (overrides `<pack>`: `<pack rule>`). Reason: `<why>`.
- Thin-CRUD routers allowed to call repositories directly: `<list>` (backend-service `Relax`).

## Reuse map

<!-- Shared code an agent should find before writing new code: path -> what it provides. -->
| Path | Provides |
|---|---|
| `<app>/deps.py` | `SessionDep`, `SettingsDep`, `CurrentUser` |
| `<app>/money.py` | `Money`, `quantize()`, currency exponents |
| `<app>/errors.py` | `DomainError` and subclasses, mapped to HTTP in `<app>/main.py` |

## Research notes

<!-- Packs written by clean-research for this project: pack id, version researched, sources. -->
- `<pack id>` (`<version>`): `<source links>`
