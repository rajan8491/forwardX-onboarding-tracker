# Integrated demo verification

Tested 30 November 2026 on the integrated `build/api` branch.

| Check | Observed result |
| --- | --- |
| PostgreSQL, HTTP and configuration tests | 51 passed using an isolated `onboardiq_test` database. Coverage includes tenant isolation, reviewer-only actions, concurrent claims, stale writes, recovery, audit rollback, and preservation of independently checked references. |
| Extraction and validation tests | 71 passed with Node’s test runner. |
| Labelled validation fixtures | Correct routing on 43/43 cases, correct evidence-support assessment on 110/110 checks, and 9/9 material blockers preserved. Discrepancy detection reported 13 true positives, zero false positives and zero false negatives on these fixtures. |
| Live provider smoke | One synthetic TXT using `gpt-4o-mini` and prompt `extract-v2-openai`. All three expected field values had matching page-one quotes. One request took 5.56 seconds. |
| Provider failure | The HTTP test injected an adapter timeout, verified persisted manual review and retried the same revision successfully. |
| Chrome with Neon | A customer signed in, created a draft, uploaded TXT, saw the DOB conflict, corrected it and reran mock analysis. A reviewer approved the latest revision. The customer reopened the approved case at 390px width. No browser runtime errors or horizontal overflow were observed. |
| Frontend and contract | Production build, ESLint and OpenAPI 3.0.3 validation passed. |

## Rehearse the correction

Sign in as the customer and enter Avery Example, DOB `2002-05-15`, and 12 Example Road. Attach [the synthetic TXT](../sample-data/demo-correction.txt) and run analysis. Confirm the cited DOB is `2001-05-15`, correct the form, save and rerun. Sign in as the reviewer and approve the ready revision with a reason. Reopen the case as the customer to see the decision.

The demo accepts UTF-8 TXT. PDF and OCR are deferred. The live evaluation covers one document. Production hosting and team presentation rehearsal are separate from these checks.

The Neon reviewer queue also contains **Synthetic Provider Timeout** in manual review. This case uses a deliberately timed-out mock provider. A customer can retry it on the same revision until a reviewer records a decision.
