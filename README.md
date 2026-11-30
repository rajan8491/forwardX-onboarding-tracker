<img width="1728" height="969" alt="Screenshot 2026-11-30 at 8 24 35 PM" src="https://github.com/user-attachments/assets/d28d3b31-4d9d-4d4c-857a-28a2e645af3d" />
# OnboardIQ

OnboardIQ is a synthetic customer-onboarding demo. Customers register with an email address, attach a supporting UTF-8 TXT or PDF document, track their application, correct requested details, and see the final employee decision. Uploads can be up to 2 MiB, and PDFs can have up to five pages. PDFs without selectable text go to manual review. The backend uses PostgreSQL, Express, bcrypt password hashes, short-lived JWTs, and parameterized SQL. The browser keeps its token and passwords in memory.

## Requirements

- Node.js 22.13+ (Node 24 recommended)
- PostgreSQL 15+

## Local setup

1. Create two local databases so API tests never use the demo database:

   ```sh
   createdb onboardiq
   createdb onboardiq_test
   ```

2. Copy `.env.example` to `.env`. Set `DATABASE_URL` to `onboardiq` and `TEST_DATABASE_URL` to `onboardiq_test`. Set a unique `JWT_SECRET` of at least 32 characters. Keep `AI_MODE=mock` for the synthetic demo.
3. Install the backend dependencies, apply migrations to the demo database, and seed a reviewer:

   ```sh
   cd backend
   npm install
   npm run db:setup
   ```

4. Start Express in one terminal:

   ```sh
   cd backend
   npm run dev
   ```

5. Start Vite in another terminal:

   ```sh
   cd frontend
   npm install
   npm run dev
   ```

   Open the URL printed by Vite (normally `http://localhost:5173`; Vite picks the next free port when needed). Vite proxies `/api` to Express on port 5100. Express serves `frontend/dist` when the frontend has been built.

The demo reviewer defaults are `demo.reviewer` / `ReviewerDemo!234`; override them in `.env` before running `npm run db:setup`. Existing email-based users can still log in with their email and password; signup uses normalized usernames and does not invent email addresses.

## Signup and review flow

- Page 1 collects username, password, and confirmation. Continue validates both passwords in the browser and creates no account.
- Page 2 collects full name, date of birth, address, and one `.txt` file. Uploads are limited to 2 MiB and 20,000 UTF-8 characters.
- Submit sends one multipart request to `POST /api/v1/auth/register` with `username`, `password`, `fullName`, `dateOfBirth`, `address`, and `file`. `confirmPassword` remains in React state and is not sent.
- Registration saves the customer, `DRAFT` application, revision-one evidence, and audit event in one transaction. The API commits before returning the JWT. Analysis runs afterward at `POST /api/v1/applications/:id/analyze`; an analysis failure keeps the account and application and is visible as a manual-review issue with retry.
- `AI_MODE=mock` is clearly labelled in the UI and never calls OpenAI. The existing LangChain.js OpenAI adapter is selected with `AI_MODE=live`, `OPENAI_API_KEY`, and `OPENAI_MODEL`. Model calls run outside database transactions.
- Employee review uses role `REVIEWER`. The seed script creates a local demo reviewer. Only a current, issue-free `READY_FOR_REVIEW` case can be approved. The customer dashboard polls the persisted case and shows “Registration successful” only after `APPROVED`.

## Commands

```sh
# Apply migrations and seed the local reviewer (DATABASE_URL only)
cd backend && npm run db:setup

# Unit and PostgreSQL API tests (TEST_DATABASE_URL must name onboardiq_test)
cd backend && npm test

# Production frontend build
cd frontend && npm run build
```

The integration test suite refuses any `TEST_DATABASE_URL` other than the dedicated `onboardiq_test` database and never reads `DATABASE_URL` for its test operations. It migrates and truncates only that test database.

## Stage 2 naming note

The Stage 2 documents describe seeded email-based accounts and call the employee role `REVIEWER`. Public registration in this flow uses a unique normalized username and always creates `CUSTOMER`; the employee UI is a label for the existing `REVIEWER` role. Login accepts either a username or an existing seeded email, without fabricating email values for new customers. Rajan and Ganesh should carry this username-based signup difference into the shared API contract and data model.
