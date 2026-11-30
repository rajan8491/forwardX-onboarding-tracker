# Evidence and policy contribution for the AI design

OnboardIQ validates extraction against the numbered text of the same application
revision. A found value requires a verbatim quote covering a recognized field
record on its cited page. The field label and normalized value must agree.
Repeated identical records are permitted. Contradictory records require review.
Role-specific labels such as Father's Name and Expiry Date cannot support the
customer name or date of birth.

The comparison rules normalize Unicode, case and whitespace while preserving
meaningful name and address components. Date parsing accepts ISO and
day–named-month–year formats and checks Gregorian calendar validity. Slash
dates and partial dates are unconfirmed. The design has no DOB age or future-date
cutoff. A future-date policy would need an agreed reference date passed by the
workflow so identical inputs remain deterministic.

The policy recommends ready for review after three supported matching
comparisons. Correctable missing fields and supported conflicts require
correction. Uncertainty and technical failure take precedence and keep any
supported conflicts blocking. Guidance is fixed. Workflow transitions,
persistence and reviewer decisions belong to the application service.

The evidence grammar covers recognized single-line TXT records. Declared
multiline addresses compare through whitespace normalization. Multiline source
records need an agreed grammar before they can be used as evidence. Instruction
detection is heuristic. The validator checks source support and performs no
document authenticity or identity verification.

## Proposed local interface

Import `validateOnboarding` from `backend/src/modules/validation/index.js`.
Supply a plain object with `declared`, `pages`, `parseStatus`, and either
`extraction` or `providerFailure`. The proposed parser mapping is
`pages: [{ page, text }]` with `parseStatus: 'parsed' | 'unreadable'`.
The validator applies the 20,000-character parsed-text limit across pages.
The extraction fields follow the Stage 2 `{ status, value, page, quote }`
example. Use null value and evidence properties for missing or ambiguous
fields. A provider failure uses a bounded uppercase `{ code }` token.

The result supplies `outcome`, `policyVersion`, evidence status and quotes per
field, ordered comparisons, issues, `hasBlockers`, and `failureCode`.
Matching comparisons also indicate whether the original strings were exactly
equal. A typed provider failure is authoritative. Partial results are evaluated
when an extraction contains individual malformed fields, but an explicit
provider failure envelope takes precedence over an accompanying extraction.

Rajan should confirm the local `NAME_CONFLICT` code, fixed `message` field,
and nullable manual-review action in the shared issue contract. Lenin should
confirm the failure-code mapping and test clean, ambiguous and failed adapter
results against the fixtures. Ganesh should wire the public entry point into
analysis finalization and test mixed issues, timeout, and stale revisions.
The fixture-backed validation check can run before the provider adapter or
database is available.

## Reproduction

Run from the repository root.

```sh
node --test backend/src/modules/validation/tests/*.test.js
node backend/src/modules/validation/evaluation/run.js
```

The evaluation consumes labelled synthetic extractions and reports each
expected and actual outcome. It measures the deterministic validator.
Live provider quality, a separate extraction baseline, and database-backed
workflows require separate evaluation.
