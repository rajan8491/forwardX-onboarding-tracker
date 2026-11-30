# OnboardIQ architecture

OnboardIQ is a JavaScript modular monolith for resolving missing, conflicting and ambiguous customer onboarding details. One Node.js process hosts Express and can serve the built React app on the same origin. Vite serves the frontend during development. PostgreSQL holds application state, parsed evidence and review history. Gemini extracts fields from synthetic documents. Local rules evaluate the evidence, and an authorized reviewer records any final simulated decision.

This build guide uses the [Stage 2 design](docs/02-design.md) and the current assignments in [todo.md](todo.md). The four-hour build delivers the customer and reviewer journeys using UTF-8 TXT first. Text-layer PDF is a follow-on once the core journey passes.

## Technology stack

| Layer | Technology | Use |
| --- | --- | --- |
| Frontend | React, Vite, Tailwind CSS, JavaScript | Customer form, upload, correction and timeline. Reviewer queue, evidence and decisions. |
| API | Node.js LTS, Express, Zod | REST routing, strict DTO validation, centralized errors and domain services. |
| Auth and request controls | bcrypt, jsonwebtoken, Helmet, CORS, express-rate-limit | Seeded accounts, short-lived JWTs, security headers, an origin allowlist when split across origins, and throttling. |
| Document intake | Multer, Node.js UTF-8 parser, optional `pdfjs-dist` | Authenticated single-file upload, bounded numbered text pages and optional text-layer PDF parsing. |
| AI | LangChain.js Gemini integration, Zod, deterministic fixture adapter | Versioned prompts, structured extraction, local schema validation and explicitly labelled mock mode. |
| Workflow and policy | JavaScript services | Explicit state transitions, conservative comparison, correction guidance and review policy. |
| Storage | PostgreSQL, `pg`, versioned SQL migrations | Parameterized repositories, transactions, relational constraints and JSONB for variable evidence. |
| Tests | Vitest, Supertest and synthetic fixtures | Rule and API tests, browser smoke checks and a separate live-model evaluation. |

Use a gitignored `.env` and a checked-in `.env.example` with placeholders. Configure `DATABASE_URL`, `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `AI_MODE`, `GEMINI_MODEL`, `GOOGLE_API_KEY`, `PORT` and, when needed, `CORS_ORIGIN`. Live mode requires model credentials. Mock mode runs against labelled fixtures and is visible in the UI. Run a structured-output smoke test before selecting the live model for the demo.

## Folder structure

```text
onboardiq/
├── architecture.md
├── todo.md
├── README.md
├── .env.example
├── contracts/                       # Shared API definitions and example payloads
├── docs/                            # Stage design, AI notes and test results
├── sample-data/                     # Labelled synthetic documents and expectations
├── frontend/
│   └── src/
│       ├── app/                     # Entry point, routing and role navigation
│       ├── shared/                  # Browser API client, session and shared UI
│       └── features/
│           ├── auth/                # Sign-in
│           ├── customer/            # Form, uploads, discrepancies and status
│           └── reviewer/            # Queue, case detail and decision controls
└── backend/
    ├── src/
    │   ├── app.js                    # Middleware and router composition
    │   ├── server.js                 # Listening and graceful shutdown
    │   ├── config/                   # Environment and PostgreSQL pool
    │   ├── middleware/               # Auth, role checks, rate limits and errors
    │   ├── shared/                   # Request IDs, error types and redacted logs
    │   └── modules/
    │       ├── auth/                 # Seeded sign-in and account lookup
    │       ├── applications/         # Routes, controller, service and repository
    │       ├── documents/            # Upload validation and text parsing
    │       ├── analysis/
    │       │   ├── analysis.service.js
    │       │   ├── analysis.repository.js
    │       │   ├── adapters/         # Gemini and fixture providers
    │       │   ├── prompts/
    │       │   └── extraction.schema.js
    │       ├── validation/          # Evidence checks, normalization and policy
    │       └── review/              # Queue, decision route, service and repository
    ├── db/
    │   ├── migrations/
    │   └── seeds/
    └── tests/                        # Unit and API integration tests
```

| Owner | Implementation boundary |
| --- | --- |
| **Rajan** | Express entry points, shared server configuration and middleware, auth, application and review routes/controllers/HTTP schemas, contracts and release integration. |
| **Ganesh** | PostgreSQL migrations and seeds, application and review services/repositories, authorized document processing, analysis run service/repository and transactional audit. |
| **Lenin** | Analysis adapters, extraction schema, versioned prompts, mock mode and provider evaluation. |
| **Manoj** | Validation module, evidence checks, policy rules, labelled fixtures and rule tests. |
| **Deepak** | Entire frontend, browser API client and both role journeys. |

Route handlers validate requests and call public service interfaces. Services apply permissions and transitions, coordinate modules and call repositories. Repositories own SQL. The review service sends decision commands to the application transition service. The analysis service sends numbered document pages to its adapter and passes the extraction plus declared values to local validation. The model receives only bounded document text and extraction instructions. Validation returns evidence and issues to the workflow, which owns all state changes.

## REST API

Base path is `/api/v1`. Protected routes accept `Authorization: Bearer <token>`. The server derives the actor and role from the verified token and account record. The browser holds the token in memory. Mutations on existing applications require the current integer `version`. The separate `revision` identifies a specific set of declared fields and evidence. Route paths below are relative to the base path.

| Method and path | Access | Input | Success |
| --- | --- | --- | --- |
| `GET /health` | Public | — | `200` with minimal service status |
| `POST /auth/login` | Public | `email`, `password` | `200` with `accessToken` and `user` |
| `GET /auth/me` | Authenticated | — | `200` with `user` containing `id`, `email` and `role` |
| `POST /applications` | Customer | Draft fields `fullName`, `dateOfBirth`, `address` | `201` with the new draft |
| `GET /applications` | Customer | Optional `limit`, `offset` | `200` with only the caller's applications |
| `GET /applications/:id` | Owner or reviewer | Application ID | `200` with the permitted case detail |
| `PATCH /applications/:id` | Owner | `version` and permitted draft fields | `200` with the updated draft and revision |
| `POST /applications/:id/document` | Owner | Multipart `file` and `version` | `200` with the new revision and document metadata |
| `POST /applications/:id/analyze` | Owner | `version` | `200` with the latest case status after bounded analysis |
| `GET /review/applications` | Reviewer | Optional `status`, `limit`, `offset` | `200` with matching review cases |
| `POST /review/applications/:id/decision` | Reviewer | `version`, `action`, `reason`, and verified evidence references for an ambiguity resolution | `200` with updated case detail |

### Payload conventions

- Drafts may start incomplete. Analysis requires all three declared fields and a supported attached document. Dates use `YYYY-MM-DD`. Edits are allowed in `DRAFT` or `CORRECTION_REQUIRED`.
- Lists return `{items, limit, offset}` with bounded page size. Case detail includes `id`, `status`, `revision`, `version`, declared fields, document metadata, current issues and the role-appropriate timeline. After analysis, include `analysisMode` as `live` or `mock`.
- Uploads accept one TXT file up to 2 MiB and extract at most 20,000 characters. Optional PDFs have a five-page cap. Validate content and applicable format signatures, discard raw bytes, and flag unreadable supported documents for manual review.
- Review actions are `REQUEST_CORRECTION`, `RESOLVE_AMBIGUITY`, `APPROVE` and `REJECT`. An ambiguity resolution records the affected issue and independently verified evidence. The server checks the current revision and action eligibility.
- Errors use `{error:{code,message,requestId}}`. Return `400` for invalid data, `401` for missing or invalid credentials, `403` for forbidden roles, `404` for absent or inaccessible customer cases, `409` for a stale version, invalid transition or active run, `413` for size limits, `415` for unsupported formats and `429` for rate limiting. The UI refetches on `409` and polls case detail while a run is `ANALYZING`.
- A provider failure after a run is claimed is represented in the persisted case as `MANUAL_REVIEW` with a typed issue. For eligible technical failures, the same analyze route retries when the reviewer has yet to act.

Example response from analysis showing a date-of-birth conflict:

```json
{
  "id": "f3b6e01a-0f39-4aab-9b98-1dc6d6722fdd",
  "status": "CORRECTION_REQUIRED",
  "revision": 2,
  "version": 5,
  "analysisMode": "live",
  "issues": [
    {
      "code": "DOB_CONFLICT",
      "field": "dateOfBirth",
      "blocking": true,
      "declared": "2002-05-15",
      "extracted": "2001-05-15",
      "evidence": { "page": 1, "quote": "DOB: 15 May 2001" },
      "action": "CONFIRM_AND_CORRECT"
    }
  ]
}
```

### Workflow states

| From | Trigger | To |
| --- | --- | --- |
| `DRAFT` | Owner submits complete draft with a supported document | `ANALYZING` |
| `ANALYZING` | All checks pass | `READY_FOR_REVIEW` |
| `ANALYZING` | Only correctable issues remain | `CORRECTION_REQUIRED` |
| `ANALYZING` | Uncertain evidence, unreadable document, expired run or provider failure | `MANUAL_REVIEW` |
| `DRAFT` or `CORRECTION_REQUIRED` | Owner changes declared fields or replaces evidence | `DRAFT` on a new revision |
| `MANUAL_REVIEW` | Owner retries an eligible technical failure | `ANALYZING` |
| `MANUAL_REVIEW` or `READY_FOR_REVIEW` | Reviewer requests a correction and records why | `CORRECTION_REQUIRED` |
| `MANUAL_REVIEW` | Reviewer verifies eligible ambiguities and all mandatory checks pass | `READY_FOR_REVIEW` |
| `READY_FOR_REVIEW` | Authorized reviewer approves the latest revision with all blockers cleared | `APPROVED` |
| `READY_FOR_REVIEW` or `MANUAL_REVIEW` | Authorized reviewer records a reasoned rejection permitted by demo policy | `REJECTED` |

The proposed routing precedence is manual review when uncertainty and correctable issues occur together. Keep all issues visible to the reviewer and keep material conflicts blocking until the customer supplies a correction and the system reanalyzes it. Final decisions are simulated and terminal.

## PostgreSQL schema

Primary keys are server-generated UUIDs. Foreign-key columns are UUIDs, timestamps are `TIMESTAMPTZ`, and revisions and versions are positive integers. Use `NOT NULL` for required columns, with optional fields identified below. Use `CHECK` constraints for finite status and role values. PostgreSQL is the durable source of truth for roles, workflow and history.

| Table | Columns and integrity |
| --- | --- |
| `users` | `id` PK, `email TEXT UNIQUE` in normalized form, `password_hash TEXT`, `role TEXT` checked to `CUSTOMER` or `REVIEWER`, `active BOOLEAN DEFAULT TRUE`, `created_at`, `updated_at`. |
| `applications` | `id` PK, `customer_id` FK → `users.id`, `status TEXT DEFAULT 'DRAFT'` checked against the workflow states, `revision INTEGER DEFAULT 1`, `version INTEGER DEFAULT 1`, nullable draft `full_name TEXT`, `date_of_birth DATE`, `address TEXT`, `created_at`, `updated_at`. |
| `documents` | `id` PK, `application_id` FK → `applications.id`, `revision INTEGER`, `media_type TEXT`, `sha256 TEXT`, `page_text JSONB` containing numbered pages or an empty array for unreadable evidence, `parse_status TEXT`, `created_at`. Unique on `(application_id, revision)`. |
| `analysis_runs` | `id` PK, `application_id` FK → `applications.id`, `revision INTEGER`, `run_status TEXT`, `lease_expires_at`, `mode TEXT` checked to `live` or `mock`, nullable `model_id TEXT` in mock mode, `prompt_version TEXT`, `policy_version TEXT`, `declared_snapshot JSONB`, nullable `extracted_fields JSONB` and `completed_at`, `created_at`. |
| `exceptions` | `id` PK, `analysis_run_id` FK → `analysis_runs.id`, nullable `field TEXT` for case-level issues, `issue_code TEXT`, `blocking BOOLEAN`, `resolution_status TEXT`, nullable `evidence JSONB`, `resolution_reason TEXT`, `resolved_by` FK → `users.id` and `resolved_at`, `created_at`. |
| `review_decisions` | `id` PK, `application_id` FK → `applications.id`, `revision INTEGER`, `reviewer_id` FK → `users.id`, `action TEXT`, `reason TEXT`, `created_at`. Append a row for each accepted reviewer action. |
| `audit_events` | `id` PK, `application_id` FK → `applications.id`, nullable `actor_id` FK → `users.id` for system events, `action TEXT`, `revision INTEGER`, nullable `old_status TEXT` for creation, `new_status TEXT`, nullable `reason_code TEXT`, `created_at`. Append events through the application service. |

**Indexes.** Use `applications(customer_id, updated_at DESC)` for customer lists and `applications(status, updated_at DESC)` for the reviewer queue. Add `analysis_runs(application_id, revision, created_at DESC)`, `exceptions(analysis_run_id)` and `audit_events(application_id, created_at, id)` for evidence and history. Create a partial unique index on `analysis_runs(application_id) WHERE run_status = 'RUNNING'` to enforce a single active run.

**Revisions.** A form-only edit copies the current parsed document to the next revision in the same transaction when a document exists. A replacement writes the newly parsed evidence to that revision. The latest case queries only evidence and analysis for the current revision. Older runs and their declared snapshots remain available for history.

**Transactions.** Lock the application row first and check actor, state and expected version. Write the application change and its audit event in one transaction. For analysis, commit the run claim and lease before calling Gemini. In a second transaction, finalize only if the run ID, revision, version and unexpired lease still match. Recover expired runs to manual review and discard late results. A review decision, any eligible issue resolutions and its audit entry commit together.

**Data boundary.** Use synthetic inputs throughout. The database stores parsed text and evidence. Logs and API errors omit tokens, secrets, document contents and raw provider payloads. Responses project permitted fields for each role.
