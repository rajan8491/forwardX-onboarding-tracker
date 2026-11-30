# OnboardIQ database and workflow

## Local setup

Use Node.js 22 and PostgreSQL. Create an empty local database named `onboardiq_demo` and a separate `onboardiq_test` database. The test connection needs permission to create a temporary schema in the test database.

Run these commands from `backend/`. This local install is available while Rajan owns the shared dependency manifest and npm scripts.

```sh
npm install --no-save --package-lock=false --legacy-peer-deps pg@8.23.1 bcrypt@6.0.0 multer@2.5.0 zod@4.6.7 vitest@4.1.12 supertest@7.3.2
node --env-file-if-exists=.env db/migrate.js
node --env-file-if-exists=.env db/seeds/demo.js
node --env-file-if-exists=.env ./node_modules/vitest/vitest.mjs run tests
```

Set these values in the shell or in the gitignored `backend/.env` before the corresponding commands.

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

The checkout contains an Express scaffold. The runtime route controllers, auth middleware, extraction schema and adapters, policy evaluator, and labelled fixture pack still need to be merged. These service interfaces bridge the Stage 2 architecture to those modules.

**Rajan.** Register the dependencies and npm scripts in the shared backend package, then construct the services with one app-wide `pg` pool. `db/postgres.js` can supply the pool if the server has none. Pass the verified `{ id, role }` actor from JWT middleware and the active account lookup. Validate and convert HTTP route and query values before invoking the service.

| Entry point | Calls |
| --- | --- |
| `createApplicationService({ pool })` | `create(actor, fields)`, `list(actor, query)`, `get(actor, id)`, `update(actor, id, { version, ...fields })` |
| `uploadTxt` and `createDocumentService({ pool })` | Run `uploadTxt` after auth. Invoke `upload(actor, id, { version: req.body.version, document: req.document })`. |
| `createAnalysisService({ pool, provider, extractionSchema, evaluate, policyVersion })` | `analyze(actor, id, { version })` |
| `createReviewService({ pool })` | `list(actor, query)`, `decide(actor, id, { version, action, reason, evidenceReferences })` |

Map `WorkflowError.code` to the architecture error envelope. Use 400 for `INVALID_INPUT` and `INVALID_EVIDENCE`, 401 for `UNAUTHENTICATED`, 403 for `FORBIDDEN`, 404 for `APPLICATION_NOT_FOUND`, 409 for `STALE_VERSION`, `INVALID_TRANSITION`, `ANALYSIS_ACTIVE`, `ANALYSIS_REQUIRED` and `BLOCKING_ISSUES`, 413 for `DOCUMENT_TOO_LARGE` and 415 for `UNSUPPORTED_DOCUMENT`. Send a generic 500 on unexpected database or server errors. Protect the upload middleware with auth, role checks and the agreed route rate limit.

**Lenin.** Pass the existing live or mock adapter as `provider = { mode, modelId, promptVersion, extract }`. The workflow calls `extract(documentText, extractionSchema, { signal })` with numbered text, with a 20-second provider deadline and a 60-second lease by default. Use the existing strict Zod extraction schema for `fullName`, `dateOfBirth` and `address`. The adapter can preserve `PROVIDER_TIMEOUT` or `PROVIDER_MALFORMED_OUTPUT` as error codes. The workflow assigns other provider failures `PROVIDER_UNAVAILABLE`.

**Manoj.** Adapt the validation and policy output to `evaluate({ declared, pages, extraction })`. Return `{ status, extractedFields, issues }` with the source-validated extraction in the agreed field shape. Each issue supplies `{ field, code, blocking, evidence?, action? }`, with `field: null` for case-level issues and `evidence: { page, quote }` when cited. Preserve every material blocker on mixed cases. Share the labelled fixture pack for the six demos below.

**Deepak.** Refresh the case after a 409 and poll while it is `ANALYZING`. Detail responses include current issues, a timeline, reviewer reasons in `reviewDecisions`, and `analysisMode` once a run exists. Reviewer detail also includes parsed pages. Use the current version for all mutations. The proposed ambiguity reference payload is `evidenceReferences: [{ issueId, page, quote }]`. This demo resolves eligible `NAME_AMBIGUOUS` issues with matching source evidence if all open issues can be resolved. Cases with remaining issues require a correction or rejection decision. The reviewer queue defaults to `MANUAL_REVIEW` and `READY_FOR_REVIEW` and also accepts explicit correction or terminal status filters.

## Demo cases and verification

The account seed creates the two sign-in identities. Set up cases with Manoj's shared synthetic TXT fixtures after the labelled pack is available. Enter complete declared fields for each application before uploading the corresponding document.

| Case | Expected analysis outcome |
| --- | --- |
| Clean match | `READY_FOR_REVIEW`, followed by a simulated reviewer decision. |
| Conflicting date of birth | `CORRECTION_REQUIRED`. Correct the form, reanalyze, then approve from the reviewer view. |
| Missing address in evidence | `CORRECTION_REQUIRED`. Supply complete evidence and rerun. |
| Ambiguous name | `MANUAL_REVIEW`. Verify the eligible reference or request a correction. |
| Date conflict and name ambiguity | `MANUAL_REVIEW` with both issues visible and the date conflict blocking approval. |
| Provider failure | `MANUAL_REVIEW` with `AI_UNAVAILABLE`. Use a mock timeout or unavailable response. |

The PostgreSQL suite uses temporary schemas in the dedicated test database and deterministic test doubles for the extraction and policy interfaces. The full JWT and browser journey, provider evaluation, and labelled fixture demo depend on the corresponding teammate modules. PDF intake is deferred.
