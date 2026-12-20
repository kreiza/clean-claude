---
id: personal-data
layer: area
summary: Review brief for code that collects, stores, moves or exposes personal, health or other special-category data
detect:
  paths: ["**/*pii*", "**/*pii*/**", "**/*gdpr*", "**/*gdpr*/**", "**/consent*/**", "**/patient*/**", "**/medical*/**", "**/phi/**", "**/ehr/**", "**/fhir/**", "**/hipaa/**"]
---
## Review brief

Review every change under these paths against this list. Treat a "no" as a blocking finding unless the project profile records an exception. These are review triggers, not legal advice: where an item needs a legal or privacy decision, the finding asks for it to be recorded (in the PR or the project's privacy records) rather than deciding it.

- **Data minimisation on every new field.**
  - A new column, schema field, form input, event property or API response field holding personal data has a stated purpose in the change. "Might be useful" is a finding.
  - Prefer the less identifying form: age band over birth date, a region over a full address, a token or hash over the raw identifier, a reference over a copy.
  - API responses and exports return only the fields the caller needs. No serialising the whole user or patient object.
- **No personal data in logs, errors, analytics or URLs.**
  - Log statements, exception messages, error responses, traces and crash reports carry ids, not names, emails, phone numbers, addresses, national ids, health details or free-text fields. Check exception messages built from the object (`f"invalid user {user}"`, `toString()`, default `repr`) and request-body logging.
  - Analytics events, product telemetry and third-party SDKs receive no direct identifiers or special-category values unless the project records that it's allowed.
  - Personal data never goes in URLs or query strings (they end up in access logs, proxies, browser history and referrers), cache keys or file names.
- **Special-category and health data is protected at rest and in transit.**
  - Racial or ethnic origin, political opinions, religious or philosophical beliefs, trade-union membership, genetic and biometric data, health, sex life or sexual orientation (GDPR Art. 9), and health records (HIPAA PHI) are stored encrypted at rest with the project's mechanism (column or field encryption, KMS-managed keys, encrypted volumes), with keys outside the database.
  - All transport uses TLS, including internal service calls and connections to the database, queue and backups.
  - New copies are findings: caches, search indexes, data-warehouse loads, backups, exports, test databases.
- **Reads are access-checked and audited, not only writes.**
  - Every endpoint or query that returns personal data checks that this caller may see this subject's record (object-level authorisation), not only that they're logged in.
  - Reads of special-category or health records, bulk reads and exports write an audit entry: who, which subject or query, when, why if the system records a reason. Audit logs hold ids, not the data itself.
  - Admin, support and "impersonate" tools are in scope.
- **Retention and deletion paths exist.**
  - New personal data has a retention period or a deletion trigger (account closure, end of contract, consent withdrawal), and a job or code path that enforces it.
  - Erasure requests reach every copy the change creates: replicas, caches, search indexes, the warehouse, files in object storage, and third-party processors called through their deletion APIs. Backups expire on schedule rather than being edited.
  - Soft delete (`deleted_at`) isn't erasure. Anonymise or hard-delete when the subject's data must go, and keep only what a recorded legal obligation requires.
- **Lawful basis and consent are recorded before processing.**
  - A new purpose for existing data, a new data category, or processing that relies on consent is flagged for the project's privacy owner.
  - Consent is checked before the processing it covers runs (sending marketing, loading tracking, sharing with a partner), stored with what was agreed, when and which version of the text, and withdrawal stops the processing.
  - No pre-ticked boxes and no bundling consent into terms acceptance in UI changes.
- **New third-party processors and cross-border transfers are flagged.**
  - A new SDK, API, logging/monitoring vendor, AI or LLM provider, email/SMS service or analytics tool that receives personal data is called out in the review, with what data it gets and where it is hosted.
  - Data leaving the EEA/UK (or the project's jurisdiction) needs a recorded transfer mechanism; the finding asks for it to be confirmed, not assumed.
  - Prompts and payloads sent to external AI services are checked for personal data like any other processor call.
- **Exports and data subject access requests (DSAR) are complete and safe.**
  - Access and portability exports include the data the change adds, in a structured machine-readable format.
  - An export only covers the requesting subject, after their identity is verified, and is delivered through an expiring, access-controlled link, not email attachments or public buckets.
  - Bulk exports (CSV downloads, admin reports) are permission-checked and audited.
- **Test fixtures use synthetic data.**
  - Fixtures, seeds, snapshots and examples use generated data (Faker or equivalent, reserved domains like `example.com`, documented test card or phone ranges). No production dumps or real records, even "anonymised" ones without a recorded method.
  - Staging and test environments that load production data are flagged.
- **Jurisdiction.** GDPR/UK GDPR applies to data about people in the EU/UK, or processed by EU/UK-established organisations; HIPAA to US covered entities and business associates handling PHI; other laws (CCPA/CPRA, LGPD, PIPEDA) may apply. The project profile records which apply; review against those and ask when unsure.

## Sensitive paths

Init proposes these defaults. The project confirms or edits them in its safeguards. Init narrows them to where personal data actually lives (user, account, patient, consent and export modules, plus the models and migrations that define those tables). The defaults point at health *data* (patient records, PHI, EHR/FHIR integrations), not service health checks; where health data lives under another name (`health_records/`, `clinical/`), init adds it.

- `**/*pii*`
- `**/*pii*/**`
- `**/*gdpr*`
- `**/*gdpr*/**`
- `**/consent*/**`
- `**/patient*/**`
- `**/medical*/**`
- `**/phi/**`
- `**/ehr/**`
- `**/fhir/**`
- `**/hipaa/**`
