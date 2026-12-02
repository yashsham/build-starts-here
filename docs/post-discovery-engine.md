# Post Discovery Engine — Technical Documentation

This document describes the Post Discovery Engine for EDXSO School Influencer Intelligence,
implemented as Prompt 06. It covers the retrieval source, search capabilities, relevance
method, selection logic, and limitations.

## 1. Overview

Given any user search phrase, the engine discovers up to **5 recent, relevant LinkedIn posts**
through a configured authorised data source. The default demo phrase is `K12 B2B Sales`.

Each result contains:

- LinkedIn post URL
- Post author
- Publication date
- Short content snippet
- Source/provider reference
- Discovery run ID
- Relevance/validation status

**Compliance:** Only authorised configured sources are used. No scraping, no unauthorized
LinkedIn access. Posts and metadata are never fabricated.

## 2. Architecture

```
POST /api/v1/discovery  →  discovery.controller.ts  →  PostDiscoveryService
                                                      →  provider adapters (demo, upload, manual-urls, licensed)
                                                      →  Supabase repositories (runs, posts)
```

### Core components

| Component               | File                                                | Responsibility                            |
| ----------------------- | --------------------------------------------------- | ----------------------------------------- |
| PostDiscoveryService    | `src/server/services/post-discovery-service.ts`     | Orchestrates the 12-step pipeline         |
| RelevanceValidator      | (inside post-discovery-service.ts)                  | Stage B relevance validation              |
| DemoProviderAdapter     | `src/server/providers/demo-provider.adapter.ts`     | Demo dataset post search                  |
| ManualUrlsAdapter       | `src/server/providers/manual-urls.adapter.ts`       | Manual LinkedIn URL source                |
| UploadProviderAdapter   | `src/server/providers/upload-provider.adapter.ts`   | User-supplied dataset source              |
| LicensedProviderAdapter | `src/server/providers/licensed-provider.adapter.ts` | Licensed third-party provider             |
| discovery.controller.ts | `src/server/controllers/discovery.controller.ts`    | HTTP API layer                            |
| discovery.routes.ts     | `src/server/routes/discovery.routes.ts`             | Route registration at `/api/v1/discovery` |
| Repositories            | `src/server/repositories/supabase/`                 | Persistence of runs and posts             |

## 3. Search Pipeline (12 steps)

1. **Validate and normalise the search phrase** — trims whitespace, enforces 2–120 char length, rejects empty/whitespace-only phrases.
2. **Load the selected data source** — maps API source string (`demo-dataset`, `uploaded-dataset`, `linkedin-urls`, `licensed-provider`) to an internal source kind.
3. **Verify phrase-based post discovery support** — checks `provider.capabilities.postSearch === "supported"`.
4. **Submit the query** — calls `provider.searchPosts()` with the normalised phrase.
5. **Retrieve results with pagination** — follows `nextCursor` up to `MAX_SEARCH_PAGES` (3) pages.
6. **Normalise post metadata** — URL, timestamp, author name, and snippet are normalised via `NormalisationService`.
7. **Validate metadata** — URL validity, author presence, date validity, snippet presence, source reference presence are tracked separately from raw values.
8. **Remove duplicate posts** — deduplicates by URL and by provider post ID.
9. **Evaluate topical relevance** — Stage B keyword validation against phrase tokens and exact phrase match.
10. **Select the five most recent qualifying posts** — newest-first by publication date; undated posts sorted after dated ones; never falsely classified as newest.
11. **Persist results** — creates a discovery run, upserts discovered posts with provenance, updates run status and counts.
12. **Return structured results** — run ID, phrase, source, target/actual counts, completion status, posts with metadata and validation warnings.

## 4. Relevance Filtering (Stage B)

The engine uses a **two-stage approach**:

- **Stage A — Candidate retrieval:** Delegated to the provider adapter. The provider returns candidate posts with its supported phrase-search capabilities. The original search phrase is preserved and passed through unchanged.

- **Stage B — Relevance validation:** `RelevanceValidator` evaluates each candidate:
  - **Keyword method (default):** Deterministic, no LLM calls. Checks for exact phrase match and individual token matches in snippet + author text.
  - **Semantic method:** Falls back to keyword when no embedding provider is configured.
  - **LLM method:** Falls back to keyword when no LLM provider is configured.

Classification statuses:

- `directly_relevant` — exact phrase match found (high confidence)
- `contextually_relevant` — multiple token matches (medium/low confidence)
- `irrelevant` — no token matches

Classification evidence and rationale are preserved per post. AI models never invent or modify source content.

## 5. Five-Post Selection

- Posts are ordered **newest first** by publication date.
- Posts with missing or invalid dates are sorted **after** dated posts and are never falsely classified as the newest.
- Maximum **5 qualifying posts** per run (configurable down to 1).
- If fewer than 5 valid posts are available, the run is marked `partial` with a reason; missing results are **never** filled with invented records.
- If no posts are found, the run is marked `failed`.

## 6. Data Validation

Each post is validated for:

- LinkedIn URL format (must be `https://linkedin.com` or subdomain, HTTPS, valid pathname)
- Required post identity (URL or provider post ID)
- Author availability
- Publication date (parsed and normalised)
- Content snippet
- Source reference

Missing optional fields are preserved as `null` and tracked as validation warnings. An otherwise valid post is **not** rejected merely because optional metadata is unavailable. Original source references and normalised values are stored separately.

## 7. Database Integration

Persistence uses existing Supabase repositories:

- **Discovery run:** Created with status `running`, then updated to `completed`/`partial`/`failed` with counts and timestamps.
- **Discovered posts:** Batch upserted via `discoveredPosts.upsertMany()` with provider/post ID, URL, author, date, snippet, matched phrase, extraction status, and provenance.
- **Run-to-post relationships:** Implicit via `run_id` on each discovered post.
- **Provenance:** Source ID, source kind, provider ID, retrieval timestamp, extraction method, and evidence references are stored per post.
- **Idempotency:** Runs are created with unique IDs; repeated discovery runs on the same phrase create separate run records, each with its own provenance.

## 8. Reliability & Performance

- **Provider pagination:** Follows `nextCursor`, capped at `MAX_SEARCH_PAGES` (3).
- **Request timeouts:** Each provider call is wrapped in `withTimeout` at `PROVIDER_TIMEOUT_MS` (10s).
- **Rate-limit compliance:** Sequential page retrieval; no uncontrolled parallel requests.
- **Partial-result preservation:** On provider failure, the run is recorded as `failed` with an error summary; partial results from earlier pages are not silently discarded.
- **Structured error reporting:** All errors use the standard API error envelope with `code`, `message`, and `details`.
- **Cancellation:** AbortSignal is passed to provider calls via `ProviderRequestContext`.

### Complexity

- **Deduplication:** O(n) time, O(n) space using `Set` for URL and provider ID tracking.
- **Selection:** O(n log n) time for sorting by date, O(n) space for the sorted array; O(1) slice to select top 5.

## 9. API Integration

### POST /api/v1/discovery

Creates and executes a discovery run.

**Request body:**

```json
{
  "phrase": "K12 B2B Sales",
  "source": "demo-dataset",
  "requestedPostLimit": 5
}
```

**Response (201):**

```json
{
  "data": {
    "runId": "...",
    "phrase": "K12 B2B Sales",
    "sourceId": "demo-dataset",
    "targetCount": 5,
    "actualCount": 5,
    "completionStatus": "complete",
    "reason": null,
    "posts": [
      {
        "url": "https://www.linkedin.com/posts/...",
        "authorName": "...",
        "publishedAt": "...",
        "snippet": "...",
        "matchedPhrase": "K12 B2B Sales",
        "relevanceStatus": "directly_relevant",
        "relevanceConfidence": "high",
        "relevanceEvidence": ["Exact phrase match: ..."],
        "relevanceRationale": "...",
        "extractionStatus": "complete",
        "metadataValidation": {
          "urlValid": true,
          "authorPresent": true,
          "dateValid": true,
          "snippetPresent": true,
          "sourceReferencePresent": true
        },
        "sourceReference": {
          "provider": "demo-dataset",
          "itemId": "...",
          "url": "...",
          "pagesProcessed": 1
        }
      }
    ],
    "warnings": []
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```

### GET /api/v1/discovery/:id

Returns a discovery run by ID (200) or 404 if not found.

### GET /api/v1/discovery/:id/posts

Returns paginated posts for a discovery run.

### GET /api/v1/discovery/:id/results

Returns 501 — analysis and ranking is a future module.

## 10. Limitations

- **Demo data is fictitious:** All `[DEMO DATA]` records are demonstration data, never presented as live LinkedIn results.
- **No live LinkedIn access:** The engine does not scrape or access LinkedIn directly. Results come only from authorised configured sources.
- **Keyword relevance by default:** Semantic and LLM relevance methods fall back to keyword when no provider is configured.
- **Maximum 5 posts per run:** Configurable downward but not upward beyond 5.
- **Supabase required:** Discovery requires a configured Supabase connection (`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` or publishable key).
- **No commenter enrichment:** Commenter profiles and post-commenter relationships are part of a separate acquisition module.

## 11. Testing

Test file: `src/test/server/post-discovery.test.ts` (651 lines, service level)
Integration test file: `src/test/server/discovery-routes.test.ts` (endpoint level)

Test coverage includes:

- Arbitrary search phrases
- K12 B2B Sales demo query
- Provider capability validation
- Empty results (failed status)
- Fewer than five results (partial status)
- More than five results (capped at 5)
- Newest-first ordering
- Duplicate post removal
- Invalid URLs and dates
- Missing optional metadata
- Irrelevant posts
- Pagination
- Provider failures and timeouts
- Repeated discovery runs (separate run IDs, provenance preserved)

All tests use deterministic mocked provider responses. No unauthorised LinkedIn access.

## 12. Source Traceability

Every post result includes a `sourceReference` object with:

- `provider` — the source ID (e.g. `demo-dataset`)
- `itemId` — the provider post ID
- `url` — the canonical post URL
- `pagesProcessed` — number of provider pages crawled

Provenance is stored per post in the database with source ID, source kind, provider ID, retrieval timestamp, extraction method, and evidence references.
