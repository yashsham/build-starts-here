# Commenter Extraction Engine — Technical Documentation

This document describes the Commenter Extraction module for EDXSO School Influencer Intelligence,
implemented as Prompt 07. It covers the extraction pipeline, identity resolution, deduplication,
post-commenter relationships, pagination, completeness tracking, and API integration.

## 1. Overview

For every discovered post, the engine retrieves all commenters accessible through the authorised
data source, extracts available profile information and LinkedIn profile links, deduplicates people
appearing across multiple posts, and preserves every post-to-commenter relationship.

A single commenter has **one canonical profile record** but may have **multiple post associations**.
Deduplicating a profile never removes relationships.

**Compliance:** Only authorised configured sources are used. No scraping, no unauthorized LinkedIn
access. Commenter profiles and links are never fabricated. Missing values are preserved as `null`;
nothing is inferred.

## 2. Architecture

```
GET /api/v1/discovery/:id/commenters  →  discovery.controller.ts
                                                      →  CommenterExtractionService
                                                      →  provider adapters (demo, upload, manual-urls, licensed)
                                                      →  Supabase repositories (profiles, relationships, posts, runs)
```

### Core components

| Component | File | Responsibility |
|-----------|------|----------------|
| CommenterExtractionService | `src/server/services/commenter-extraction.service.ts` | Orchestrates the 11-step extraction pipeline |
| commenter-identity utility | `src/server/utils/commenter-identity.ts` | Profile identity resolution, provenance building, profile fact merging |
| commenter-extraction value objects | `src/server/domain/value-objects/commenter-extraction.ts` | Extraction statuses, pagination progress, result types |
| DemoProviderAdapter | `src/server/providers/demo-provider.adapter.ts` | Demo dataset commenter retrieval |
| LicensedProviderAdapter | `src/server/providers/licensed-provider.adapter.ts` | Licensed third-party provider (contract skeleton) |
| ManualUrlsAdapter | `src/server/providers/manual-urls.adapter.ts` | Manual URL source (no commenter retrieval) |
| UploadProviderAdapter | `src/server/providers/upload-provider.adapter.ts` | Upload dataset source (no per-post commenter retrieval) |
| CommenterProfileRepository | `src/server/repositories/supabase/commenter-profile-repository.ts` | Profile upsert (fill-missing-only, batch) |
| PostCommenterRelationshipRepository | `src/server/repositories/supabase/post-commenter-repository.ts` | Idempotent relationship inserts |
| discovery.controller.ts | `src/server/controllers/discovery.controller.ts` | HTTP API: GET /discovery/:id/commenters |
| acquisition.controller.ts | `src/server/controllers/acquisition.controller.ts` | HTTP API: POST /acquisition/commenter-extraction |

## 3. Extraction Pipeline (11 steps)

1. **Load discovered posts** — Retrieves all posts for the discovery run via full pagination of `DiscoveredPostRepository.listByRun()`.
2. **Verify commenter-extraction capability** — Checks `provider.capabilities.commentRetrieval === "supported"`. Returns `failed` if unsupported or not registered.
3. **Request commenters for each post** — Calls `provider.listCommenters()` per post with bounded concurrency (`MAX_COMMENTER_CONCURRENCY = 3`).
4. **Process provider pagination** — Follows `nextCursor`/`hasMore` up to `MAX_COMMENTER_PAGES = 10` pages per post. Provider timeout is 10s per page.
5. **Validate and normalise** — Each commenter is resolved through `resolveCommenterIdentity()` which normalises URLs, validates identifiers, and returns null for unresolvable records.
6. **Resolve profile identity** — Identity priority: (1) canonical LinkedIn URL, (2) provider profile ID, (3) provisional name+organisation key. People are never merged on name alone.
7. **Deduplicate profiles across posts** — In-memory `Map<identityKey, index>` deduplication using canonical identity keys from `resolveProfileIdentity()`.
8. **Create or update profile records** — Batch upsert via `CommenterProfileRepository.upsertMany()` (fill-missing-only, preserves existing non-null facts).
9. **Persist every post-commenter relationship** — Idempotent inserts via `PostCommenterRelationshipRepository.createManyIfAbsent()` (unique on `post_id, commenter_id`). Deduplicating a profile never removes associations.
10. **Record extraction status and completeness** — Updates the discovery run with final status (`completed`/`partial`/`failed`), counts, and error summary.
11. **Return aggregated extraction results** — Returns per-post and aggregate metrics including pages processed, unique commenters, duplicates, and completeness.

## 4. Identity Resolution & Deduplication

### Identity priority

1. **Stable authorised external profile ID** (`provider_profile_id`)
2. **Canonical LinkedIn profile URL** (normalised — strongest browser-safe identity)
3. **Permitted provider-specific stable identifier**

### Normalisation

URL variations are safely normalised before comparison:
- Query strings, fragments, trailing slashes removed
- Hostname lowercased, `www.` prefix stripped
- Only `https://linkedin.com/in/...` or `https://linkedin.com/pub/...` paths accepted
- `canonicalizeProfileUrl()` from `src/server/domain/value-objects/identity.ts`

### Rules

- People are **never merged based only on matching names**
- Missing profile URLs are **not** used to invent identifiers
- No aggressive fuzzy matching
- Original source identifiers are preserved
- Ambiguous identity cases (no usable identifier) are recorded for review via warnings

### Complexity

- **Deduplication:** O(n) time, O(n) space using `Map` for identity-key tracking
- **Relationship construction:** O(m) time where m = total commenter occurrences across all posts

## 5. Post-Commenter Relationships

For every commenter found on a post, a relationship record is persisted containing:

- Post ID
- Commenter ID (canonical profile)
- Discovery run ID
- Source reference
- Comment timestamp (if available)
- Extraction timestamp
- Extraction status
- Evidence (comment ID, excerpt, commented at, source URL)
- Provenance (source ID, source kind, provider ID, retrieval timestamp, method, evidence refs)

**Unique constraint:** `(post_id, commenter_id)` — enforced by the database and the repository's idempotent `createManyIfAbsent()`.

**Critical:** If the same commenter appears on three posts, all three relationships are preserved. Profile deduplication never removes associations.

## 6. Pagination & Completeness

### Tracked metrics

- Pages requested and processed
- Commenters retrieved
- Unique profiles identified
- Duplicate records encountered
- Failed pages
- Provider pagination completion
- Extraction start/end times

### Statuses

- `pending` — Extraction not yet started
- `running` — Extraction in progress
- `completed` — All posts fully extracted
- `partial` — Some pages failed or provider indicated limits
- `failed` — Extraction failed (no commenters extracted at all)

**Never report complete** if pages remain inaccessible, pagination fails, or the provider indicates a result limit.

**Limitation disclosure:** A provider's accessible commenter list may not represent every person who commented on LinkedIn. This is clearly reported in warnings and the `providerLimitReached` flag.

## 7. Data Normalisation

Only available fields are extracted:

| Field | Source | Nullable |
|-------|--------|----------|
| Full name | Provider commenter | Yes |
| LinkedIn profile URL | Provider commenter | Yes |
| External profile ID | Provider commenter | Yes |
| Current role | Provider commenter | Yes |
| Organisation | Provider commenter | Yes |
| Location | Provider commenter | Yes |
| Source metadata | Built by service | No |

Missing values are preserved as `null`. Job titles, organisations, locations, and identities are never inferred. No AI classification is performed in this module.

## 8. Database & Performance

### Existing repositories used

- `CommenterRepository` — Profile upserts (fill-missing-only)
- `PostCommenterRepository` — Idempotent relationship inserts
- `PostRepository` — Post status updates
- `DiscoveryRunRepository` — Run status and counts

### Implementation

- **Batch upserts** — `upsertMany()` for profiles
- **Batch relationship inserts** — `createManyIfAbsent()` for relationships
- **Idempotent processing** — Relationship inserts skip existing `(post_id, commenter_id)` pairs
- **Transactional writes** — Repository operations are independent; run status is saved after all persistence
- **Indexed identity lookups** — Database unique constraint on `(workspace_id, identity_key)`
- **Efficient pagination** — Offset-based pagination via PostgREST `Range` header
- **Safe retry behaviour** — Provider calls use `withTimeout()` (10s); failed pages preserve earlier results

## 9. API Integration

### GET /api/v1/discovery/:id/commenters

Returns unique commenter count, commenter profile details, associated post IDs and URLs, extraction status, and source provenance.

**Response:**
```json
{
  "data": {
    "runId": "...",
    "uniqueCommenterCount": 12,
    "commenters": [
      {
        "id": "...",
        "identityKey": "url:https://www.linkedin.com/in/john-doe",
        "identityKind": "canonical_url",
        "canonicalProfileUrl": "https://www.linkedin.com/in/john-doe",
        "displayName": "John Doe",
        "headline": null,
        "currentRole": "Director",
        "organization": "Example Corp",
        "location": "London, UK",
        "providerProfileId": "ext-123",
        "provenance": { ... },
        "associatedPosts": [
          {
            "postId": "...",
            "postUrl": "https://www.linkedin.com/posts/...",
            "commentedAt": "2026-11-24T10:00:00.000Z",
            "extractionStatus": "complete"
          }
        ],
        "extractionStatus": "complete"
      }
    ],
    "pagination": { ... }
  },
  "meta": { "requestId": "...", "timestamp": "..." }
}
```

### Discovery status endpoint

`GET /api/v1/discovery/:id` returns the discovery run with updated `status`, `counts` (commenters, relationships), and `error_summary` reflecting commenter extraction results.

## 10. Error Handling

| Error | Handling |
|-------|----------|
| Provider access denied | Returns `failed` status with error summary; preserves earlier results |
| Unsupported commenter extraction | Returns `failed` with `UNSUPPORTED_COMMENTER_EXTRACTION` code |
| Rate limits | Provider call fails; page recorded as failed; earlier commenters preserved |
| Timeouts | `withTimeout()` (10s) per provider call; timeout = failed page |
| Failed pagination pages | Failed page count incremented; pagination stops for that post; earlier pages preserved |
| Missing profile identifiers | Commenter skipped; recorded in `duplicateRecordsEncountered`; warning added |
| Duplicate records | Idempotent relationship inserts; `skipped` count reported |
| Database write failures | Warning added; extraction continues; run status reflects partial/failure |
| Partial extraction | Status `partial`; completeness `partial`; never labelled `complete` |
| Empty commenter lists | Handled normally; `uniqueCommenters: 0`; completeness `complete` |

## 11. Testing

Test file: `src/test/server/commenter-extraction.test.ts` (13 tests)

Coverage includes:

- One post with multiple commenters
- Same commenter across multiple posts (dedup + relationship preservation)
- Duplicate profile URLs with normalisation differences
- Missing profile URLs (provider ID fallback)
- Commenters with no usable identifier (skipped + review warning)
- Different people with identical names (not merged)
- Complete pagination
- Partial pagination (page failure preserves earlier results)
- Provider rate limits and failures
- Empty commenter lists
- Duplicate relationship prevention (idempotent re-runs)
- Multiple discovery runs sharing profiles

All tests use deterministic mocked provider responses. No unauthorised LinkedIn access.

## 12. Limitations

- **Demo data is fictitious:** All `[DEMO DATA]` records are demonstration data, never presented as live LinkedIn results.
- **No live LinkedIn access:** The engine does not scrape or access LinkedIn directly. Results come only from authorised configured sources.
- **Licensed provider:** The licensed provider adapter is a contract skeleton. No provider requests are made until verified against a documented API.
- **Manual URL / Upload sources:** Do not support per-post commenter retrieval.
- **Maximum 10 commenter pages per post:** Configurable limit to prevent unbounded pagination.
- **Supabase required:** Commenter extraction requires a configured Supabase connection.

## 13. Source Traceability

Every commenter profile includes a `provenance` object with:
- `sourceId` — the source ID (e.g. `demo-dataset`)
- `sourceKind` — the source kind (e.g. `demo`)
- `providerId` — the provider ID
- `retrievedAt` — ISO timestamp of retrieval
- `extractionMethod` — e.g. `commenter-extraction`
- `evidenceRefs` — references to the source comment/post

Every post-commenter relationship includes `provenance` and `evidence` arrays citing the comment ID, excerpt, timestamp, and source URL.
