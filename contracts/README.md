# OnboardIQ API

Open or import [openapi.yaml](openapi.yaml) in Swagger Editor or Postman. This self-contained OpenAPI 3.0.3 file is the first team contract, version `0.1.0`. The **Available** tag covers the three endpoints implemented on `build/api`. The **Planned** tag covers eight application and reviewer operations that teammates can develop against using the fixtures below. Calls to planned paths currently return `404`.

Requests use `/api/v1`. Every response includes a server-generated `X-Request-Id`. API errors include the same ID in the body. See [error.json](error.json).

| Available endpoint | Request | Success |
| --- | --- | --- |
| `GET /health` | Public | `200 {"status":"ok"}` indicates that Express is serving requests. |
| `POST /auth/login` | JSON with `email` and `password` | `200` with `accessToken` and `user`. Five attempts per minute per IP and normalized email. |
| `GET /auth/me` | `Authorization: Bearer <accessToken>` | `200` with `user` containing the current account ID, email and role. |

Bearer tokens expire after 15 minutes. Keep the token in browser memory and sign in again after a `401`.

To try both roles, send a JSON object containing the seeded account’s email and password to `POST /auth/login`. Copy the returned `accessToken` into bearer-token authorization and call `GET /auth/me`. Its `user.role` identifies the customer or reviewer.

## Local setup

Use Node.js 22 (22.12 or later), 24 or 26. Run these commands from the repository root.

```sh
npm ci --prefix backend
npm test --prefix backend
npm start --prefix backend
```

With the defaults, health is available at `http://localhost:5000/api/v1/health`. For sign-in, copy `.env.example` to `.env` in the repository root. Set `DATABASE_URL` to a PostgreSQL database with Ganesh’s seeded `users` table and generate a private `JWT_SECRET`. Set `CORS_ORIGIN` to the frontend origin when serving the browser app separately. Restart Express after editing the configuration. When database and signing settings are omitted, login returns `503 AUTH_UNAVAILABLE`.

## Workflow integration examples

The following fixtures illustrate planned application and review payloads for the frontend and workflow owners. The user identities and document excerpts are synthetic.

- [customer.json](customer.json) shows a sign-in result, a paginated application list and the evidence returned for a date-of-birth correction.
- [reviewer.json](reviewer.json) shows a reviewer session, filtered queue, case detail and two alternative decision requests for the same case.

Use `version` from the latest response when submitting a mutation. A `409` requires refetching case detail. The separate `revision` identifies the declared fields and evidence used in that analysis. Render `analysisMode` from the response.

Two workflow details are proposed for agreement before integration. The list endpoints use a default page size of 20 and a maximum of 100. For `RESOLVE_AMBIGUITY`, the reviewer sends `verifiedEvidence` entries pairing the issue’s `id` with a `sourceRef` for the independently checked evidence. The reviewer fixture includes a complete example.
