# OnboardIQ database and workflow

## Local setup

Use Node.js 22 and PostgreSQL. Create an empty local database named `onboardiq_demo` and a separate `onboardiq_test` database. The test connection needs permission to create a temporary schema in the test database.

From the repository root, configure the private root `.env`, install the locked backend dependencies and run the migration and seed commands.

```sh
npm ci --prefix backend
npm run db:migrate --prefix backend
npm run db:seed --prefix backend
npm test --prefix backend
```

Export `TEST_DATABASE_URL` for the isolated integration suites.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URI for the application database. Demo seeding accepts `onboardiq_demo`, `onboardiq_dev` and `onboardiq_test`. |
| `DEMO_CUSTOMER_PASSWORD` | Local demo password for `customer@example.test`, 12–72 UTF-8 bytes. |
| `DEMO_REVIEWER_PASSWORD` | Local demo password for `reviewer@example.test`, 12–72 UTF-8 bytes. |
| `TEST_DATABASE_URL` | PostgreSQL URI for `onboardiq_test`. Without it, Vitest skips the PostgreSQL suite and runs the TXT tests. |
| `DEMO_DATABASE_URL` | Explicit PostgreSQL URI for `onboardiq_demo`, used by the reset command. |

The seed command uses bcrypt and preserves the account IDs on subsequent seeds. Reseeding updates the hashes to match the supplied passwords and reactivates the two demo accounts.

## Reset the demo

Stop the demo application, set `DEMO_DATABASE_URL` to the dedicated demo database, then run the reset and seed commands.

```sh
node --env-file-if-exists=.env db/seeds/demo.js reset --confirm-onboardiq-demo
node --env-file-if-exists=.env db/seeds/demo.js
```

The reset checks the actual database name before clearing the seven workflow tables. The migration ledger stays populated. For the reseed command, point `DATABASE_URL` at the same demo database.

## Storage and transactions

- `users` stores seeded identities, roles and bcrypt hashes. `applications` stores the declared form, workflow state, revision and optimistic version.
- `documents` stores the checksum, parse status and numbered pages for each revision. A form edit copies the parsed evidence forward and older revisions remain available for workflow history. A successful upload creates a revision, including a repeat upload of the same file. A form patch with identical values returns the existing version.
- `analysis_runs` stores leases, provider metadata, declared snapshots and validated extraction. A partial unique index makes the single `RUNNING` row the active run reference. `exceptions` stores run-specific issues, blocking flags, evidence and reviewer resolutions.
- `review_decisions` and `audit_events` record the decision and workflow history. Verified ambiguity references are attached to the resolved issue. Provider failure classifications are stored as issue and audit codes. Audit writes contain IDs, statuses, revision and controlled reason codes.
- Mutations lock the application row, check role, scope, version and transition, and apply workflow changes and the audit event in one transaction. Analysis commits the claim first, runs the provider outside any transaction, and finalizes in a new transaction after checking the run ID, revision, post-claim version and PostgreSQL lease. A late result returns the latest case without applying its outcome.
- Case reads and retries can recover an expired run. Reviewer queue reads recover a bounded batch before listing cases. `recoverExpiredAnalyses(pool, { limit })` also supports a periodic host job. Only an untouched technical failure can retry on the same revision.

The schema follows [Architecture.md](../../Architecture.md). It uses account email as the display identifier and stores parsed evidence without a filename. Run IDs are derived from `analysis_runs`. Blank or whitespace-only UTF-8 TXT is stored as unreadable and routes to manual review during analysis. Invalid UTF-8 and other unsupported formats return an upload error. The parser supports TXT up to 2 MiB and 20,000 Unicode characters.

## Controller and AI integration

Express constructs the workflow with the application PostgreSQL pool, verifies the active account for each request, and mounts the routes under `/api/v1`. [Composition](../src/config/workflow.js) · [HTTP contract](../../contracts/openapi.yaml)

| Entry point | Calls |
| --- | --- |
| `createApplicationService({ pool })` | `create(actor, fields)`, `list(actor, query)`, `get(actor, id)`, `update(actor, id, { version, ...fields })` |
| `uploadDocument` and `createDocumentService({ pool })` | Run `uploadDocument` after auth. Invoke `upload(actor, id, { version: req.body.version, document: req.document })`. |
| `createAnalysisService({ pool, provider, extractionSchema, evaluate, policyVersion })` | `analyze(actor, id, { version })` |
| `createReviewService({ pool })` | `list(actor, query)`, `decide(actor, id, { version, action, reason, verifiedEvidence })` |

Map `WorkflowError.code` to the architecture error envelope. Use 400 for `INVALID_INPUT` and `INVALID_EVIDENCE`, 401 for `UNAUTHENTICATED`, 403 for `FORBIDDEN`, 404 for `APPLICATION_NOT_FOUND`, 409 for `STALE_VERSION`, `INVALID_TRANSITION`, `ANALYSIS_ACTIVE`, `ANALYSIS_REQUIRED` and `BLOCKING_ISSUES`, 413 for `DOCUMENT_TOO_LARGE` and 415 for `UNSUPPORTED_DOCUMENT`. Send a generic 500 on unexpected database or server errors. Protect the upload middleware with auth, role checks and the agreed route rate limit.

The extraction adapter returns fields and provider metadata. The workflow passes the declared snapshot, numbered pages and extracted fields into the local validator. Customer responses expose current issues. Reviewer responses also expose the source-checked fields, document pages, policy version, verified references and allowed decisions. An ambiguity decision accepts `verifiedEvidence: [{ issueId, sourceRef }]`. The service validates the current issue and document quote and records the independent source and decision together.

## Demo cases and verification

The account seed creates the two sign-in identities. The [demo TXT](../../sample-data/demo-correction.txt) is ready for a browser rehearsal. Enter complete declared fields for each application before uploading the corresponding document.

| Case | Expected analysis outcome |
| --- | --- |
| Clean match | `READY_FOR_REVIEW`, followed by a simulated reviewer decision. |
| Conflicting date of birth | `CORRECTION_REQUIRED`. Correct the form, reanalyze, then approve from the reviewer view. |
| Missing address in evidence | `CORRECTION_REQUIRED`. Supply complete evidence and rerun. |
| Ambiguous name | `MANUAL_REVIEW`. Verify the eligible reference or request a correction. |
| Date conflict and name ambiguity | `MANUAL_REVIEW` with both issues visible and the date conflict blocking approval. |
| Provider failure | `MANUAL_REVIEW` with `AI_UNAVAILABLE`. Use a mock timeout or unavailable response. |

The PostgreSQL suite uses temporary schemas in the dedicated test database and deterministic test doubles for the extraction and policy interfaces. The [integration results](../../docs/04-test-results.md) cover the full JWT and browser journey, live provider smoke and labelled fixtures. PDF intake is deferred.
