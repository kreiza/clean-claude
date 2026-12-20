---
id: deploy
layer: area
summary: Review brief for pipelines, deployment manifests and infrastructure as code
detect:
  paths: ["**/Jenkinsfile*", ".github/workflows/**", ".gitlab-ci.yml", "**/deploy/**", "**/helm/**", "**/k8s/**", "**/kubernetes/**", "**/*.tf", "**/terraform/**"]
---
## Review brief

Review every change under these paths against this list. Treat a "no" as a blocking finding unless the project profile records an exception.

- **No secrets in values or pipeline files.**
  - No tokens, passwords, keys, connection strings or kubeconfigs in Helm values, manifests, `.tf`/`.tfvars`, `Jenkinsfile`s or workflow files. This includes base64 in a `Secret` manifest, which is encoding, not encryption.
  - Secrets come from the secret store: the CI's credentials (`withCredentials`, `secrets.*`, masked CI/CD variables), a secrets manager, or an encrypted-at-rest mechanism the project already uses (Sealed Secrets, SOPS, External Secrets).
  - Secrets aren't echoed, passed on the command line where they're logged, or written to artifacts.
- **Production diffs are called out.**
  - Any change to production values, overlays or workspaces (`values/production/**`, `overlays/prod/**`, `prod.tfvars`) is listed explicitly in the review, with old and new value.
  - A change meant for one environment doesn't silently land in a shared base that every environment inherits.
- **Everything is pinned.**
  - Image tags are immutable versions or digests, never `latest` or a moving branch tag.
  - Third-party GitHub Actions are pinned by full commit SHA, with the version in a comment. First-party (`actions/*`) at least by major tag, per the project's rule.
  - Helm charts, Terraform providers and modules have version constraints, and the lock file (`.terraform.lock.hcl`) is committed.
- **Resources are bounded.**
  - Every container sets CPU and memory requests, and a memory limit.
  - Liveness and readiness probes exist and point at the right endpoints. A probe change can take a whole service down.
- **There is a rollback path.**
  - The change can be undone by redeploying the previous version: the previous image or chart version still exists, and the deploy isn't one-way.
  - Schema or data changes that a rollback can't undo are flagged, and ordered expand-then-contract with the migrations area.
- **Pipelines keep their checks.**
  - A finding: a pipeline edit that removes, skips or weakens a check, including the clean-claude `run-checks` step, a test, lint, scan or approval gate. That covers `continue-on-error`, `|| true`, `allow_failure: true`, `when: never`, `if: false`, a removed stage or a narrowed trigger.
  - A finding: widened permissions (`permissions: write-all`, new `contents: write` or `id-token: write`, broader IAM roles or service-account bindings).
  - A finding: widened OIDC trust (a cloud role trusting more repos, branches, environments or `*` subjects).
  - `pull_request_target` and workflows that run fork code with secrets are blocking.
- **IaC doesn't destroy state by accident.**
  - Read the plan, not only the diff: any `destroy` or `-/+ replace` of a stateful resource (databases, buckets, volumes, queues, KMS keys, DNS zones) is a blocking finding unless the plan says why.
  - Renames and moves use `moved` blocks or `state mv`, not delete-and-create.
  - Stateful resources keep `prevent_destroy`, deletion protection or the equivalent.
- **Promotion order is respected.**
  - Changes go through the project's environments in order (e.g. dev → staging → production). No direct-to-production edit that skips them, unless the profile records a hotfix path.
  - The same artifact (image digest, chart version) is promoted, not rebuilt per environment.

## Sensitive paths

Init proposes these defaults. The project confirms or edits them in its safeguards. Where the repo separates environments, init narrows them to the production paths, e.g. `deploy/**/values/production/**`, plus the pipeline files.

- `**/Jenkinsfile*`
- `.github/workflows/**`
- `.gitlab-ci.yml`
- `**/deploy/**`
- `**/helm/**`
- `**/k8s/**`
- `**/kubernetes/**`
- `**/*.tf`
- `**/terraform/**`
