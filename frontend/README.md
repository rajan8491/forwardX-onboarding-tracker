# OnboardIQ frontend

Install the locked dependencies with `npm ci`. Use `npm run dev` for development, `npm run lint` to check the source, and `npm run build` to generate the production assets.

The development server proxies `/api/v1` to `http://localhost:5000`. Set `ONBOARDIQ_API_TARGET` in the environment or in an ignored `.env.local` to use a different backend. The production app uses same-origin API paths. Sign in with the seeded accounts supplied by the backend owner.

## Browser rehearsal

1. Sign in as the customer. Create a synthetic draft, attach a UTF-8 TXT document up to 2 MiB, and run analysis with a date of birth that differs from the document.
2. Read the issue, quoted evidence and timeline. Correct the date, save the draft, and run analysis again. Confirm that the revision advances and the case reaches Ready for review.
3. Sign out and sign in as the reviewer. Filter for ready cases, open the same application, and verify the submitted and extracted fields, analysis mode and latest revision. Record a simulated decision with a reason.
4. Reopen the case as the customer and check the updated status and timeline. Repeat with the provider-failure fixture to verify manual review and any eligible retry.
5. Verify keyboard operation and mobile layout. Use a second reviewer session to change the case before submitting a decision in the first session. Check that a stale response refreshes the first view and asks the reviewer to check the new revision.

The team backend must provide the seeded roles, API, workflow and data for a merged-build rehearsal. The ambiguity-resolution UI follows the API branch’s OpenAPI v0.1.0 proposed request shape, `verifiedEvidence: [{ issueId, sourceRef }]`, using the independently checked synthetic source for each eligible issue.
