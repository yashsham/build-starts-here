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

| Method | Path                                                | Notes                                                                                                                |
| ------ | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| POST   | `/api/v1/discovery`                                 | Body per `CreateDiscoveryRequest`; optional `Idempotency-Key` (8–128 URL-safe chars) is validated but not yet stored |
| GET    | `/api/v1/discovery/{id}`                            | `id` is 1–64 URL-safe chars; includes `commenterExtraction` summary                                                  |
| GET    | `/api/v1/discovery/{id}/posts`                      | Paginated                                                                                                            |
| GET    | `/api/v1/discovery/{id}/commenters`                 | Paginated; returns commenter profiles with associated post IDs and URLs                                              |
| POST   | `/api/v1/discovery/{id}/commenters/extract`         | Triggers commenter extraction for all discovered posts in the run                                                    |
| GET    | `/api/v1/discovery/{id}/commenters/:profileId`      | Returns structured profile details, completeness, provenance, and enrichment status                                  |
| POST   | `/api/v1/discovery/{id}/analyse`                    | Triggers AI analysis for all commenter profiles in the run                                                           |
| GET    | `/api/v1/discovery/{id}/analysis`                   | Returns paginated analysis results for the run                                                                       |
| POST   | `/api/v1/discovery/{id}/semantic-evaluate`          | Triggers semantic embedding evaluation for all commenter profiles                                                    |
| GET    | `/api/v1/discovery/{id}/semantic-evaluation`        | Returns semantic evaluation status and results for the run                                                           |
| GET    | `/api/v1/discovery/{id}/results`                    | Paginated, ranked                                                                                                    |

### `GET /api/v1/discovery/{id}/commenters`

Returns commenter profiles for a discovery run with post-to-commenter traceability.

**Response `data`:**
- `runId` — the discovery run ID
- `uniqueCommenterCount` — total unique commenters across all posts
- `commenters[]` — each with `id`, `identityKey`, `identityKind`, `canonicalProfileUrl`, `displayName`, `headline`, `currentRole`, `organization`, `location`, `providerProfileId`, `provenance`, `associatedPosts[]` (postId, postUrl, commentedAt, extractionStatus), `extractionStatus`
- `pagination` — standard pagination envelope

### `POST /api/v1/discovery/{id}/commenters/extract`

Triggers commenter extraction for every discovered post in the run. Returns aggregated extraction results including per-post pagination, completeness, dedup counts, and relationship counts.

**Response `data`:** `AggregatedCommenterExtractionResult` with `status`, `completeness`, `uniqueCommenters`, `relationshipsCreated`, `relationshipsSkipped`, `pagesRequested`, `pagesProcessed`, `failedPages`, `providerLimitReached`, `perPost[]`, `warnings`.

### `GET /api/v1/discovery/{id}/commenters/:profileId`

Returns a single commenter profile with structured professional details, completeness assessment, field-level provenance, and enrichment status.

**Response `data`:**
- `id`, `identityKey`, `identityKind` — profile identity
- `canonicalProfileUrl`, `displayName`, `headline`, `currentRole`, `organization`, `location`, `providerProfileId` — professional fields
- `associatedPosts[]` — postId, postUrl, commentedAt, extractionStatus for each linked post
- `completeness` — percentage, availableFields, missingFields, enrichmentStatus, dataFreshness
- `enrichmentStatus`, `lastEnrichedAt` — enrichment lifecycle state
- `provenance`, `firstSeenAt`, `lastSeenAt` — source provenance and timestamps

### `POST /api/v1/discovery/{id}/analyse`

Triggers AI analysis for every commenter profile in the discovery run. Returns aggregated analysis results including per-profile status, provider/model metadata, and caching information.

**Response `data`:** `AggregatedAnalysisResult` with `status`, `totalProfiles`, `analysesCompleted`, `analysesSkipped`, `analysesFailed`, `cacheHits`, `providerLimitReached`, `perProfile[]`, `warnings`.

Each `perProfile` entry includes `commenterId`, `status`, `assessment` (school-ecosystem relevance, decision authority, confidence, indicators, rationale, evidence), `model` (provider, modelId, promptVersion), `inputHash`, `tokensUsed`, `latencyMs`, and `error`.

### `GET /api/v1/discovery/{id}/analysis`

Returns paginated analysis results for a discovery run.

**Response `data`:**
- `runId` — the discovery run ID
- `analyses[]` — each analysis with commenterId, status, assessment, model metadata, inputHash, timestamps
- `pagination` — standard pagination envelope

### `POST /api/v1/discovery/{id}/semantic-evaluate`

Triggers semantic embedding evaluation for every commenter profile in the discovery run. Compares profile embeddings against target category embeddings using cosine similarity, and combines with Prompt 09 LLM classification for hybrid evaluation.

**Response `data`:** `AggregatedSemanticResult` with `status`, `totalProfiles`, `profilesEmbedded`, `profilesSkipped`, `profilesFailed`, `embeddingProvider`, `embeddingModel`, `embeddingDimensions`, `providerLimitReached`, `cacheHits`, `perProfile[]`, `warnings`.

Each `perProfile` entry includes `commenterId`, `categorySimilarities[]` (categoryId, categoryLabel, similarity, evidence, source), `maxSimilarity`, `bestMatchCategory`, `embeddingError`, `warnings`.

### `GET /api/v1/discovery/{id}/semantic-evaluation`

Returns semantic evaluation status for a discovery run.

**Response `data`:**
- `runId` — the discovery run ID
- `semanticEvaluation` — evaluation results or null if not yet run
- `message` — status message
- `pagination` — standard pagination envelope

## AI Provider Configuration

- **Groq** (primary): `GROQ_API_KEY`, `GROQ_BASE_URL`, `GROQ_MODEL` environment variables
- **NVIDIA NIM** (fallback): `NVIDIA_API_KEY`, `NVIDIA_BASE_URL`, `NVIDIA_MODEL` environment variables
- **Embeddings** (optional): `EMBEDDING_PROVIDER_ID`, `EMBEDDING_MODEL_ID`, `EMBEDDING_BASE_URL`, `EMBEDDING_DIMENSIONS`, `EMBEDDING_API_KEY` — when not configured, structured LLM classification is used instead

## Data-source semantics

- **demo-dataset** — bundled, clearly labelled fictitious records.
- **uploaded-dataset** — CSV/JSON supplied by the operator.
- **linkedin-urls** — references only; no content is fetched automatically.
- **licensed-provider** — contract-backed integration; disabled until
  configured and verified.

The API does not scrape LinkedIn, does not claim access it does not have, and
does not invent missing professional facts.
