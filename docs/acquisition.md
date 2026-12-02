# Acquisition Layer — EDXSO School Influencer Intelligence

This document describes the data acquisition layer (Prompt 04/05) for EDXSO
School Influencer Intelligence. It covers provider adapters, the acquisition
service, normalisation, import pipeline, and database integration.

## Architecture Overview

The acquisition layer is provider-agnostic. All adapters implement the domain
interfaces defined in `src/server/domain/interfaces/providers.ts`. The
`AcquisitionService` orchestrates the full pipeline: run creation → post
discovery → commenter extraction → persistence.

```
┌─────────────────────────────────────────────────────────────────┐
│                      Acquisition Service                         │
│  (orchestrates: run → posts → commenters → persistence)          │
└─────────────────────────────────────────────────────────────────┘
                              │
        ┌───────────┬─────────┼─────────┬───────────┐
        ▼           ▼         ▼         ▼           ▼
   Demo Provider  Manual URLs   Upload   Licensed   (future)
   Adapter        Adapter      Adapter   Provider   adapters
   [DEMO DATA]    Validation    CSV/JSON   Contract   ...
                 & dedup      import       stubbed
```

## Compliance — Non-Negotiable

The following are **never** implemented:

- Unauthorised LinkedIn scraping
- Login/session-cookie extraction
- CAPTCHA bypass
- Authentication or access-control bypass
- Rate-limit evasion
- Hidden API or undocumented endpoint exploitation

A publicly visible LinkedIn page does not automatically grant permission to
scrape or reuse its data. Direct LinkedIn search/comment retrieval only works
when a configured source actually supports it.

## Provider Adapters

### Demo Provider Adapter (`demo-provider.adapter.ts`)

- **Source kind**: `demo`
- **Status**: Always available, no external dependency
- **Capabilities**: post search, comment retrieval, profile enrichment (all supported)
- **Data**: Bundled `DEMO_DATASET` — 5 sample posts, 12 commenters, 25 relationships
- **Labelling**: Every record is visibly labelled `[DEMO DATA]`
- **Verification**: Always verified

The demo provider is deterministic and used for development, evaluation, and as
a fallback when no authorised provider is configured.

### Manual URLs Adapter (`manual-urls.adapter.ts`)

- **Source kind**: `manual_urls`
- **Status**: Always available
- **Capabilities**: None (post search, comment retrieval, enrichment all unsupported)
- **Purpose**: Validates and deduplicates user-supplied LinkedIn post URLs
- **Compliance**: URLs are stored as references only. No post content or
  comments are automatically retrieved. Pasting a URL does not imply access to
  private comments.

### Upload Provider Adapter (`upload-provider.adapter.ts`)

- **Source kind**: `upload`
- **Status**: Always available
- **Capabilities**: File import supported
- **Formats**: CSV and JSON (max 10 MB)
- **Validation**: File size, file extension, required fields, duplicate detection
- **Compliance**: Only processes files the operator has the right to process

### Licensed Provider Adapter (`licensed-provider.adapter.ts`)

- **Source kind**: `licensed_provider`
- **Status**: Only active when `LICENSED_PROVIDER_ID`, `LICENSED_PROVIDER_BASE_URL`,
  and `LICENSED_PROVIDER_API_KEY` are all configured
- **Verification**: Remains `configured_unverified` until a real verification
  call succeeds against the provider's documented API
- **Capabilities**: Unknown until verified
- **Compliance**: No provider requests are made until verified

## Acquisition Service

The `AcquisitionService` (`src/server/services/acquisition.service.ts`)
orchestrates the full pipeline:

1. **Create discovery run** — Persists run metadata with status `running`
2. **Discover posts** — Calls the configured provider's `searchPosts()`
3. **Persist posts** — Batch upsert via `DiscoveredPostRepository.upsertMany()`
4. **Extract commenters** — Bounded concurrency (max 3 parallel) per post
   via the provider's `listCommenters()`
5. **Persist commenters** — Deduplicated upsert via
   `CommenterProfileRepository.upsert()` (fill-missing-only)
6. **Persist relationships** — Idempotent via
   `PostCommenterRelationshipRepository.createManyIfAbsent()`
7. **Update run** — Final status (`completed`/`partial`/`failed`) and counts

### Error Handling

- Failed runs are recorded with status `failed` and an error summary — never
  silently discarded
- Partial extraction results are preserved with `extractionStatus: "partial"`
- Provider timeouts use `withTimeout()` (10 seconds per call)
- Transient failures use `retry()` with exponential backoff
- All errors are logged with request correlation IDs

## Normalisation Service

The `NormalisationService` (`src/server/services/normalisation.service.ts`)
provides reusable normalisers:

| Normaliser              | Input                                   | Output             | Notes                              |
| ----------------------- | --------------------------------------- | ------------------ | ---------------------------------- |
| `normaliseUrl`          | URL string                              | `NormalisedUrl`    | Detects LinkedIn post/profile URLs |
| `normaliseName`         | string                                  | `string \| null`   | Trim, collapse whitespace          |
| `normaliseTimestamp`    | ISO string                              | `string \| null`   | Validates, never invents           |
| `normaliseOrganisation` | string                                  | `string \| null`   | Same as name                       |
| `normaliseLocation`     | string                                  | `string \| null`   | Same as name                       |
| `normaliseHeadline`     | string                                  | `string \| null`   | Same as name                       |
| `normaliseProfileId`    | string                                  | `string \| null`   | Provider-specific ID               |
| `buildIdentityKey`      | profile URL / provider ID / name \| org | Identity key       | URL > provider ID > provisional    |
| `deduplicateCommenters` | Commenter results                       | Unique + index map | Map/Set-based dedup                |

**Rules**: Never invent missing fields. Preserve original source values. Do not
merge profiles solely because names match.

## Database Integration

Uses the existing Supabase repositories (Prompt 04):

| Repository                            | Method                 | Purpose                          |
| ------------------------------------- | ---------------------- | -------------------------------- |
| `DiscoveryRunRepository`              | `create()`, `save()`   | Run lifecycle and status         |
| `DiscoveredPostRepository`            | `upsertMany()`         | Batch post insertion with dedup  |
| `CommenterProfileRepository`          | `upsert()`             | Fill-missing-only profile merge  |
| `PostCommenterRelationshipRepository` | `createManyIfAbsent()` | Idempotent relationship creation |

All writes are idempotent:

- Posts: upsert on `(run_id, provider_post_key)`
- Profiles: upsert on `(workspace_id, identity_key)`
- Relationships: insert only if absent on `(post_id, commenter_id)`

## Import Pipeline

CSV/JSON import via `UploadProviderAdapter.parseFile()`:

1. Validate file size (max 10 MB) and extension (`.csv`, `.json`)
2. Parse using the existing `discovery-model.ts` parsers
3. Label posts/commenters with source metadata
4. Detect duplicates within the dataset
5. Return accepted/rejected/duplicated counts

### Import Template (CSV)

```csv
postId,postUrl,postAuthor,postDate,postSnippet,phrase,source,commenterId,commenterName,profileUrl,currentRole,organisation,location,indicators,relevanceScore,rationale,confidence
post-1,https://www.linkedin.com/posts/user/post-1,John Doe,2026-11-24T14:30:00Z,"[DEMO DATA] Test post",K12 B2B Sales,Uploaded Dataset,person-1,Jane Smith,https://www.linkedin.com/in/jane-demo,Director,Acme Corp,London,"Consultant,Director",85,"Strong decision influence","High"
```

### Import Template (JSON)

```json
{
  "posts": [
    {
      "id": "post-1",
      "url": "https://www.linkedin.com/posts/user/post-1",
      "author": "John Doe",
      "publishedAt": "2026-11-24T14:30:00Z",
      "snippet": "[DEMO DATA] Test post",
      "phrase": "K12 B2B Sales",
      "source": "Uploaded Dataset"
    }
  ],
  "commenters": [
    {
      "id": "person-1",
      "name": "Jane Smith",
      "profileUrl": "https://www.linkedin.com/in/jane-demo",
      "currentRole": "Director",
      "organisation": "Acme Corp",
      "location": "London"
    }
  ],
  "relationships": [{ "postId": "post-1", "commenterId": "person-1" }]
}
```

## API Endpoints

| Endpoint                                           | Method | Description                                             |
| -------------------------------------------------- | ------ | ------------------------------------------------------- |
| `POST /api/v1/acquisition/discovery`               | POST   | Create and execute a discovery run                      |
| `GET /api/v1/acquisition/discovery/:id`            | GET    | Get a discovery run                                     |
| `GET /api/v1/acquisition/discovery/:id/posts`      | GET    | List posts for a run                                    |
| `GET /api/v1/acquisition/discovery/:id/commenters` | GET    | List commenters for a run                               |
| `GET /api/v1/acquisition/discovery/:id/results`    | GET    | Ranked results (501 — future module)                    |
| `POST /api/v1/acquisition/import`                  | POST   | Import CSV/JSON dataset (501 — multipart not yet wired) |
| `POST /api/v1/acquisition/urls/validate`           | POST   | Validate and deduplicate manual URLs                    |
| `POST /api/v1/acquisition/providers/verify`        | POST   | Verify all registered providers                         |

Discovery endpoints are also available at `POST /api/v1/discovery` etc. (same
handlers, mounted under both `/discovery` and `/acquisition/discovery`).

## Configuration

| Variable                     | Required    | Description                                         |
| ---------------------------- | ----------- | --------------------------------------------------- |
| `SUPABASE_URL`               | Production  | Supabase project URL                                |
| `SUPABASE_SERVICE_ROLE_KEY`  | Production  | Server-only key for writes                          |
| `SUPABASE_PUBLISHABLE_KEY`   | Optional    | Health probe key                                    |
| `DISCOVERY_PROVIDER`         | Optional    | `demo`, `upload`, `manual_urls`, `licensed`, `none` |
| `LICENSED_PROVIDER_ID`       | Conditional | Licensed provider identifier                        |
| `LICENSED_PROVIDER_BASE_URL` | Conditional | Licensed provider base URL                          |
| `LICENSED_PROVIDER_API_KEY`  | Conditional | Licensed provider API key                           |

## Testing

130 tests pass (102 original + 28 new for Prompt 05):

- URL validation and deduplication
- CSV/JSON import validation
- Provider capability checks
- Commenter deduplication
- Multiple post associations
- Demo data labelling
- Provider verification

External providers are mocked in automated tests. No live LinkedIn access is
used.

## Files Changed

### New files:

- `src/server/domain/value-objects/acquisition.ts` — Acquisition result types
- `src/server/services/normalisation.service.ts` — URL/name/timestamp normalisers
- `src/server/services/acquisition.service.ts` — Orchestration service
- `src/server/providers/demo-provider.adapter.ts` — Demo provider
- `src/server/providers/manual-urls.adapter.ts` — Manual URL intake
- `src/server/providers/upload-provider.adapter.ts` — CSV/JSON upload
- `src/server/providers/licensed-provider.adapter.ts` — Licensed provider stub
- `src/server/controllers/acquisition.controller.ts` — API controllers
- `src/server/routes/acquisition.routes.ts` — API routes
- `src/server/validators/import.ts` — Import validation schemas
- `src/test/server/acquisition.test.ts` — 28 new tests
- `docs/acquisition.md` — This document

### Modified files:

- `src/server/container.ts` — Wires acquisition service and providers
- `src/server/app.ts` — Mounts acquisition routes
- `src/server/routes/discovery.routes.ts` — Uses acquisition controllers
- `docs/implementation-plan.md` — Updated phase status
- `supabase/migrations/*` — Fixed PL/pgSQL issues (Prompt 04)
