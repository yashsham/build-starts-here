# EDXSO API

Versioned JSON API served by the same Cloudflare Worker as the TanStack Start
UI. Hono handles `/api/*`; every other path falls through to SSR.

- Base path: `/api/v1`
- Contract: `GET /api/v1/openapi.json` (OpenAPI 3.1)
- Correlation: every response carries `x-request-id`; clients may send a
  URL-safe `x-request-id` (8–64 chars) to have it echoed.
- Caching: all API responses set `cache-control: no-store`.

## Envelope

Success:

```json
{
  "data": {},
  "meta": {
    "requestId": "5f0c…",
    "timestamp": "2026-12-01T00:00:00.000Z",
    "pagination": {
      "limit": 25,
      "offset": 0,
      "total": 4,
      "hasMore": false,
      "nextOffset": null
    }
  }
}
```

`pagination` is present only on list endpoints.

Error:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [{ "path": "phrase", "message": "…" }]
  },
  "meta": { "requestId": "5f0c…", "timestamp": "2026-12-01T00:00:00.000Z" }
}
```

Codes: `VALIDATION_ERROR` (400), `NOT_FOUND` (404), `NOT_IMPLEMENTED` (501),
`DEPENDENCY_ERROR` (502), `CONFIGURATION_ERROR` (503), `TIMEOUT` (504),
`INTERNAL_ERROR` (500). 5xx messages and details are intentionally generic.

## Implemented endpoints

### `GET /api/v1/health`

Liveness plus dependency status. Returns `200` when healthy or degraded by an
optional dependency, `503` when a required dependency (Supabase in production)
fails.

`data`: `status` (`ok | degraded | unhealthy`), `checks[]`, `version`,
`environment`, `timestamp`. Each check has `name`, `status`
(`ok | degraded | error | configured | not_configured`), `configured`,
`required`, `latencyMs`, `message`.

AI providers are reported as `configured` or `not_configured`; health does not
probe them, so an enabled provider is never implied to be reachable.

### `GET /api/v1/sources`

Lists the acquisition channels the product can offer, with pagination and
optional `kind` / `status` filters (`limit` 1–100, `offset` ≥ 0).

A source is `available` only when it needs no external credential (demo,
upload, manual URLs). A licensed provider is `not_configured` or
`configured_unverified`; it is never reported as `available` before
verification succeeds. Responses contain no keys, URLs or provider secrets.

## Contract-only endpoints (HTTP 501)

These validate input and then return `501 NOT_IMPLEMENTED`. They never return
fake IDs, counts or records. The error details name the endpoint and the
planned module.

| Method | Path                                | Notes                                                                                                                |
| ------ | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/v1/discovery`                 | Body per `CreateDiscoveryRequest`; optional `Idempotency-Key` (8–128 URL-safe chars) is validated but not yet stored |
| GET    | `/api/v1/discovery/{id}`            | `id` is 1–64 URL-safe chars                                                                                          |
| GET    | `/api/v1/discovery/{id}/posts`      | Paginated                                                                                                            |
| GET    | `/api/v1/discovery/{id}/commenters` | Paginated                                                                                                            |
| GET    | `/api/v1/discovery/{id}/results`    | Paginated, ranked                                                                                                    |

`POST /api/v1/discovery` accepts `phrase` (2–120 chars) and `source`:
`authorized-provider`, `linkedin-urls`, `uploaded-dataset`, `demo-dataset`.
`postUrls` (max 50) is required only for `linkedin-urls` and must be HTTPS
LinkedIn URLs; `datasetId` is required for `uploaded-dataset`;
`requestedPostLimit` is 1–5 (default 5).

## Data-source semantics

- **demo-dataset** — bundled, clearly labelled fictitious records.
- **uploaded-dataset** — CSV/JSON supplied by the operator.
- **linkedin-urls** — references only; no content is fetched automatically.
- **licensed-provider** — contract-backed integration; disabled until
  configured and verified.

The API does not scrape LinkedIn, does not claim access it does not have, and
does not invent missing professional facts.
