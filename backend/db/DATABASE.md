# OnboardIQ database reference

OnboardIQ uses PostgreSQL to store user accounts, onboarding applications, document evidence, analysis results, reviewer decisions, and workflow history. The Express backend opens a shared Node.js `pg` connection pool using `DATABASE_URL` from the root `.env`. Database queries use parameterized SQL through repositories. [Connection and transaction helper](postgres.js)

## Tables

| Table | Purpose | Important columns and constraints |
| --- | --- | --- |
| `users` | Accounts for customers and employer reviewers. | `id`, unique `email`, optional `username`, `password_hash`, `role`, `active`, and timestamps. Roles are `CUSTOMER` and `REVIEWER`. Passwords are stored as bcrypt hashes. Usernames are unique regardless of case when present. |
| `applications` | The active onboarding case owned by a customer. | `customer_id` references `users`. The form stores `full_name`, `date_of_birth`, and `address`. `status`, `revision`, and `version` track the workflow. |
| `documents` | Parsed document evidence for an application revision. | `application_id` and `revision` are unique together. `page_text` holds numbered pages as JSONB, `sha256` holds the file checksum, and `media_type` and `parse_status` describe the input. Unreadable documents store an empty page array. The uploaded file bytes are discarded after parsing. |
| `analysis_runs` | Each attempt to analyze a specific application revision. | Stores the run status, lease expiry, declared-data snapshot, validated extracted fields, provider mode, model ID, prompt version, policy version, and timestamps. A partial unique index allows one `RUNNING` run per application. |
| `exceptions` | Issues identified by an analysis run. | `analysis_run_id` identifies the run. The row records the issue code, affected field, blocking flag, evidence, and resolution status. A resolved issue also identifies the reviewer, reason, and resolution time. |
| `review_decisions` | Employer reviewer decisions for a specific application revision. | Stores `application_id`, `revision`, `reviewer_id`, `action`, `reason`, and `created_at`. Actions include `MARK_UNDER_REVIEW`, `REQUEST_CORRECTION`, `RESOLVE_AMBIGUITY`, `APPROVE`, and `REJECT`. |
| `audit_events` | The history of application workflow changes. | Stores the application, optional actor, revision, action, previous and new statuses, reason code, and timestamp. Workflow services append events in the same transaction as the related change. |
| `schema_migrations` | The migration runner's record of applied SQL files. | `name` is the primary key and `applied_at` records when the migration ran. |

UUIDs identify workflow records and connect them through foreign keys. PostgreSQL uses `DATE` for date of birth and `TIMESTAMPTZ` for event times. JSONB stores flexible structures such as numbered document pages, extracted fields, and issue evidence. [Base schema](migrations/001_onboarding.sql)

## Relationships

```mermaid
erDiagram
    users ||--o{ applications : owns
    applications ||--o{ documents : has
    applications ||--o{ analysis_runs : has
    analysis_runs ||--o{ exceptions : reports
    applications ||--o{ review_decisions : receives
    users ||--o{ review_decisions : records
    applications ||--o{ audit_events : tracks
```

A customer can have several applications. Each application can have many revisions, with up to one document record for each revision. Each analysis run belongs to one application revision and can report multiple exceptions. Review decisions record their reviewer and revision, so the history remains traceable after the case changes.

## How database writes follow the workflow

1. A customer creates a draft. The backend inserts an application and appends its creation event.
2. Uploading a document creates a new revision and stores the parsed evidence for that revision. A form-only correction creates a new revision and copies the current parsed evidence forward.
3. Before calling the AI provider, the backend commits a `RUNNING` analysis row with a lease and marks the application `ANALYZING`. The provider call runs outside the database transaction.
4. A second transaction records validated fields and issues. It checks that the active run, revision, version, and lease still match. Expired runs move the case to `MANUAL_REVIEW`. Late results cannot update a superseded case.
5. An employer reviewer can mark a case `UNDER_REVIEW`, request a correction, resolve an eligible ambiguity, approve, or reject it. The decision, any issue resolutions, application status, and audit event commit together. Approval requires completed analysis of the current revision with all blocking issues cleared.

For example, a date-of-birth mismatch creates an exception and can send the case to `CORRECTION_REQUIRED`. Correcting the date creates another revision. The earlier run and its issue remain in history, and the new revision needs its own analysis. [Employer review migration](migrations/003_employer_review.sql)

### Revision and version

- **Revision** identifies the exact submitted fields and document evidence being analyzed.
- **Version** changes when the case changes, including when analysis starts or a reviewer acts on the same revision. The server checks the version supplied by the client and rejects stale updates.

## Integrity and performance

- Foreign keys connect accounts, applications, runs, decisions, and audit records.
- Check constraints enforce valid roles, application and run statuses, reviewer actions, and issue-resolution fields.
- Transactions use row locks and version checks to coordinate concurrent updates. When a write fails, the transaction rolls back, including any audit write made in that transaction.
- Indexes support customer application lists, reviewer queues, revision analysis lookups, expired leases, and history queries. [Workflow indexes](migrations/002_workflow_indexes.sql)

## Configuration and commands

| Setting | Use |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection for the app, migrations, and demo seeding. |
| `DEMO_CUSTOMER_PASSWORD` and `DEMO_REVIEWER_PASSWORD` | Passwords used when seeding the synthetic accounts. |
| `TEST_DATABASE_URL` | A separate `onboardiq_test` database for PostgreSQL integration tests. Set it in the shell before running the suite. |
| `DEMO_DATABASE_URL` | The dedicated `onboardiq_demo` connection for the guarded reset command. |

Run from the repository root after configuring PostgreSQL and the root `.env`.

```sh
npm ci --prefix backend
npm run db:migrate --prefix backend
npm run db:seed --prefix backend
npm test --prefix backend
```

The migration runner applies pending files in order and records them in `schema_migrations`. The seed script creates or updates the two synthetic accounts. For connection settings and the demo reset procedure, see the [database setup guide](README.md).
