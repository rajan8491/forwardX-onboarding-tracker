# Customer Onboarding Tracker

**Team:** ForwardX

## Team members

1. Rajan Kumar Yadav
2. Sabavath Ganesh
3. Kurakula Lenin Kumar
4. Sabavat Manoj Chauhan
5. Deepak Thakur

## OnboardIQ

Customers submit synthetic onboarding details and a UTF-8 TXT document. The app checks the evidence and shows corrections. Reviewers can request changes, resolve supported ambiguities and record a simulated decision. Express serves the React app and API together. PostgreSQL stores each revision, decision and audit event.

## Deploy the prepared demo

Open [Deploy to Render](https://render.com/deploy?repo=https://github.com/rajan8491/forwardX-onboarding-tracker/tree/build/api). Supply the `DATABASE_URL` for the seeded Neon `onboardiq_demo` database from your private local `.env`, then approve the deployment. The blueprint builds both apps, generates a signing secret and applies pending migrations. The existing demo accounts keep their passwords. [Render blueprint](render.yaml)

Sign in as `customer@example.test` or `reviewer@example.test` using `DEMO_CUSTOMER_PASSWORD` or `DEMO_REVIEWER_PASSWORD` from that local file. The default extraction mode is labelled **Mock analysis** in the UI. For live extraction set `AI_MODE=live`, `OPENAI_API_KEY` and `OPENAI_MODEL` on the server.

## Run locally

Use Node.js 24 or 26. From the repository root run:

```sh
npm ci --prefix backend
npm ci --prefix frontend
npm run build --prefix frontend
npm start --prefix backend
```

Open the port printed by Express. A fresh database needs the settings from [.env.example](.env.example), then `npm run db:migrate --prefix backend` and `npm run db:seed --prefix backend`. Seeding uses a dedicated `onboardiq_demo`, `onboardiq_dev` or `onboardiq_test` database and the two private demo passwords. The current Neon demo is already seeded.

The [API contract](contracts/openapi.yaml) describes all eleven operations. Run `npm test --prefix backend` for the test suite. Set `TEST_DATABASE_URL` to a separate `onboardiq_test` database to include PostgreSQL integration tests. See the [verification results](docs/04-test-results.md).
