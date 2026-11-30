# OnboardIQ implementation checklist

See the [integrated build verification](docs/04-test-results.md) for observed results, scope and the demo walkthrough.

**Team ForwardX · Stage 3 build: 4 hours · Stage 4 test: 45 minutes · Stage 5 presentation: 45 minutes**

Build one React app, one modular Express backend and one PostgreSQL database. The first working slice uses a synthetic TXT document. The customer signs in, creates an application, uploads evidence, fixes a discrepancy and reruns analysis. A reviewer inspects the latest revision and records a simulated decision. Use [Architecture.md](Architecture.md) for the folder layout, technology stack, API contract and PostgreSQL schema. The [Stage 2 design](docs/02-design.md) provides the design rationale.

## Ownership

| Member | Owns | Suggested branch |
| --- | --- | --- |
| **Rajan** | Express setup, environment config, auth and RBAC, application REST API, reviewer REST API, API contract and release integration | `build/api` |
| **Ganesh** | PostgreSQL migrations and seeds, repositories, document upload and parsing, workflow transactions and audit writes | `build/database-workflow` |
| **Lenin** | LangChain.js OpenAI adapter, structured extraction schema, versioned prompt, mock adapter and provider evaluation | `build/ai-extraction` |
| **Manoj** | Evidence validation, field normalization, deterministic comparison and policy outcomes, labelled fixtures and rule tests | `build/ai-validation` |
| **Deepak** | React/Vite/Tailwind setup, shared frontend API client, customer and reviewer screens, browser verification | `build/frontend` |

Rajan owns the HTTP routes and controllers in `applications/` and `review/`. Ganesh owns their workflow services and repositories, `documents/`, and `backend/db/`. In `backend/src/modules/analysis/`, Ganesh owns `analysis.service.js` and `analysis.repository.js`. Lenin owns `adapters/`, `prompts/` and `extraction.schema.js`. Manoj owns `backend/src/modules/validation/` and `sample-data/`. Deepak owns `frontend/`. Each member fixes issues in their own files. For a cross-module change, agree on the contract first and use linked PRs. Rajan coordinates shared config, root files and merges.

## Phase 1 — Scaffold and agree on contracts · 0:00–0:45

- [x] **Rajan** created the Express app, `/api/v1` router and `GET /api/v1/health`. Added `.env.example`, request IDs, central error handling and customer/reviewer examples for pagination, revisions, versions, issue codes and errors. [First API contract](contracts/openapi.yaml) · [Setup and examples](contracts/README.md)
- [x] **Ganesh** creates versioned migrations for users, applications, documents, analysis runs, exceptions, review decisions and audit events. Add foreign keys, status constraints, indexes and an active-run uniqueness guard. Seed distinct synthetic customer and reviewer accounts with hashed passwords and verify migrations on an empty database.
- [x] **Lenin** defines the live/mock adapter interface. Smoke-test structured output through the LangChain.js OpenAI adapter using synthetic text and record the configured model. Verify the deterministic `AI_MODE=mock` path for local tests and fallback.
- [x] **Manoj** defines the evidence-validation result and policy issue shape with Lenin and Ganesh. Label fixtures for a clean match, conflicting DOB, missing address, ambiguous name and a mixed conflict-plus-ambiguity case.
- [x] **Deepak** scaffolds React/Vite/Tailwind, role-based navigation and the shared API client. Start both journeys against Rajan’s response fixtures.

**Exit check.** Express and PostgreSQL start, both demo accounts are seeded, the frontend can build against agreed responses, and the team has verified a live or mock extraction path.

## Phase 2 — Build the first vertical slice · 0:45–1:45

- [x] **Rajan** implemented `POST /api/v1/auth/login` and `GET /api/v1/auth/me`. Sign-in validates credentials and returns `accessToken` and `user`. Authenticated requests load the active account and its current role from PostgreSQL.
- [x] **Rajan** implemented customer application create/list/detail/patch and `POST /applications/:id/document` under `/api/v1`. Validate inputs, enforce ownership and reject stale mutations with `409`. Wire multipart `file` and `version` to Ganesh’s module.
- [x] **Ganesh** implements parameterized PostgreSQL repositories, scoped reads and versioned draft writes. Accept one UTF-8 TXT file up to 2 MiB and cap parsed text at 20,000 characters. Store numbered pages or an unreadable flag and discard file bytes. Add a new revision and invalidate prior results when declared fields or evidence change. Copy the current parsed document forward on a form-only edit.
- [x] **Lenin** implements the strict extraction schema for full name, DOB and address with `found`, `missing` or `ambiguous` status and page/quote evidence. Implement the fixture adapter and OpenAI structured-output parsing through the same interface.
- [x] **Manoj** checks that found values are supported by the field label and exact quote on the cited page. Normalize dates and text conservatively, compare declared versus extracted values, and map issues to fixed correction messages. Unit-test the starter fixtures as the corresponding rules become available.
- [x] **Deepak** connects sign-in, draft creation, editing, TXT upload and the application status view to the API. Hold the bearer token in memory. Build the reviewer queue and case detail against fixtures while the review endpoints are in progress.

**Exit check.** A seeded customer can sign in, save a draft, attach a synthetic TXT document and retrieve the saved application from PostgreSQL. The frontend can show a sample reviewer case, and the fixture adapter and rules pass the starter cases.

## Phase 3 — Integrate analysis, correction and review · 1:45–2:45

- [x] **Rajan** bound the login limit to `POST /api/v1/auth/login` and verified the sixth attempt within a minute returns `429` for the same IP and normalized email.
- [x] **Rajan** exposed `POST /applications/:id/analyze`, `GET /review/applications` and `POST /review/applications/:id/decision` under `/api/v1`. Support queue filters and bounded pagination. Require `version`, `action` and `reason` for decisions, plus verified evidence references for `RESOLVE_AMBIGUITY`. Return role-appropriate evidence, issue actions, `analysisMode`, status and timeline data. Bind upload and analysis limits to the appropriate routes.
- [x] **Ganesh** claims analysis with an active run ID, revision, version and lease in a short transaction. Call the adapter outside the transaction. Commit outcomes only for the matching active run and recover expired runs into `MANUAL_REVIEW`. Enforce all workflow transitions, including eligible technical retry and reviewer correction requests. Commit status, issue resolutions, review decisions and audit events atomically. Allow simulated approval only for the latest revision with all blockers cleared.
- [x] **Lenin** wires bounded synthetic document text into the live adapter, without account identifiers or model tools. Add a provider deadline and typed failures for unavailable, malformed or timed-out output. Return the mode, model and prompt version for run records.
- [x] **Manoj** completes policy routing for missing or conflicting details, uncertain evidence, unreadable documents and provider failure. Route clean cases to `READY_FOR_REVIEW`, correctable-only cases to `CORRECTION_REQUIRED` and uncertainty or technical failure to `MANUAL_REVIEW`. When both types occur, send the case to manual review, keep all issues visible and preserve material blockers. Share the agreed outcome fixtures with Ganesh and Deepak.
- [x] **Deepak** integrates evidence cards, current revision, correction actions, reanalysis and the status timeline. Refetch on `409` and poll while `ANALYZING`. Connect both reviewer views to the API, show live/mock mode, and wire `REQUEST_CORRECTION`, `RESOLVE_AMBIGUITY`, `APPROVE` and `REJECT` with reason and current version.

**Exit check.** A conflicting DOB produces a source-backed correction request and blocks approval. The customer corrects the application and reruns analysis for the new revision. The reviewer inspects the latest result and records a simulated decision with an audit entry. An AI timeout reaches manual review.

## Phase 4 — Verify and stabilize · 2:45–3:30

- [x] **Rajan** verified the health and auth API with 17 automated tests, including expired tokens, strict login input, request IDs and redacted error responses. A separate smoke check used a temporary PostgreSQL database to verify both roles could sign in and that deactivation revoked access to `/auth/me`. [API tests](backend/tests/http.test.js)
- [ ] **Rajan** checks the remaining protected endpoints, cross-customer reads and writes, reviewer-only actions, workflow inputs and error responses. Verify that secrets, raw provider responses and sensitive fields stay out of workflow errors, logs and the staged diff.
- [x] **Ganesh** tests concurrent analysis requests, stale customer edits and review actions, expired runs, late provider results and audit-write failure rollback. Add bounded text-layer PDF only after the TXT journey and priority tests pass. If shipped, check signature, the five-page limit, size and text caps, and scanned or empty PDFs. Otherwise record TXT-only support.
- [x] **Lenin** checks valid structured extraction, invalid model output and timeout handling. Run a small separate live smoke test if the provider is available. Verify that mode is reported accurately.
- [x] **Manoj** checks missing values, ambiguous dates, unsupported quotes, conflicting fields and suspicious instructions in documents. Verify that mixed issues reach manual review without clearing blockers, and that uncertain evidence stays unconfirmed.
- [ ] **Deepak** tests customer and reviewer journeys on the merged build, including loading, access errors, stale actions and empty states. Check keyboard operation, labelled inputs and mobile layout.

**Exit check.** The main journey and provider-failure path pass on a merged commit. The README records deferred scope and any remaining limitations.

## Phase 5 — Freeze and prepare the demo · 3:30–4:00

- [ ] **Rajan** verifies install, migrate, seed, run and test commands from a clean checkout. Record the Stage 3 build commit used for dedicated testing and document setup, synthetic demo accounts, live/mock mode and implemented scope.
- [ ] **Ganesh** verifies a reproducible seed and reset procedure against a dedicated demo database, plus the evidence, decision and audit entries for the rehearsal case.
- [ ] **Lenin** drafts `docs/03-ai-design.md` with the adapter, model configuration, prompt version, schema and fallback. **Manoj** adds evidence checks, policy rules, fixture expectations and limitations in a coordinated edit.
- [ ] **Deepak** rehearses the customer and reviewer sequence with both seeded roles and confirms the UI shows the latest revision, its evidence, the final status and the analysis mode.
- [ ] **All five** rehearse a conflicting DOB, correction, reanalysis and simulated reviewer decision. Keep a second seeded case ready to show manual review on provider failure. Confirm the displayed mode matches the demo configuration.

**Exit check.** A teammate can start the app from the README and reproduce both demo paths using the same seeds and build commit.

## Phase 6 — Dedicated testing and presentation

- [ ] **Stage 4 · 45 minutes.** Rajan and Ganesh verify API access, state transitions, concurrency and audit behavior. Lenin evaluates the model separately from mock runs and records the model, mode, sample size, extraction accuracy and latency. Manoj records evidence support and discrepancy detection against the labelled expectations, using a rules-only baseline where available. Deepak reruns both browser journeys after fixes. Rajan consolidates actual results, skipped checks and limitations in `docs/04-test-results.md`.
- [ ] **Before Stage 5.** Rajan verifies the final pushed commit, pushes the `hackathon-final` tag and checks that the remote tag points to the demo commit. Confirm the submission links required by the organisers.
- [ ] **Stage 5 · 45 minutes.** Show the customer and reviewer journey, the provider-failure path and the test results. Rajan covers API and roles, Ganesh covers PostgreSQL and audit, Lenin covers structured extraction and fallback, Manoj covers evidence and routing, and Deepak walks through the React workflow.

**Scope for the four-hour build.** Use synthetic data and keep decisions simulated. Protect the complete TXT workflow before adding text-layer PDF or UI polish. OCR, queues, LangGraph, generated guidance and cloud deployment can wait.
