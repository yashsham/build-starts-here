# Implementation plan

Status legend: **done** in this phase, **next** designed but not built,
**blocked** waiting on an external dependency.

## Phase 0 — Audit (done)

Repository, build, tests, routes, domain model and UI reviewed. Baseline
recorded in `docs/audit.md`.

## Phase 1 — Backend foundation (done)

- **done** Domain entities and value objects: run, post, commenter profile,
  relationship, analysis, score, data source, pagination, provenance, identity.
- **done** Repository and provider ports; clock, logger and Supabase gateway
  interfaces.
- **done** Zod-validated configuration with production requirements and safe
  summary.
- **done** Hono app mounted in the Worker entry, with request ID, structured
  logging, request timeout and a central error handler.
- **done** `GET /api/v1/health` with dependency-aware status (`200`/`503`).
- **done** `GET /api/v1/sources` with pagination, filters and honest
  `configured_unverified` semantics.
- **done** `GET /api/v1/openapi.json` contract; discovery operations documented
  with `501` and `x-implementation-status`.
- **done** Discovery routes validate params/query/body/idempotency key, then
  return `501 NOT_IMPLEMENTED` without creating records.
- **done** Utilities: envelope, pagination, retry/backoff, abortable timeout,
  bounded concurrency, redacting logger.
- **done** Tests (Node environment): config, health, sources, discovery routes,
  openapi, errors/logging, middleware, resilience, identity/pagination.
- **done** Documentation: `docs/api.md`, `docs/architecture.md`,
  `docs/backend-setup.md`, `.dev.vars.example`.

## Phase 2 — Persistence (done)

Schema and migrations created in `supabase/migrations/`:

- `20261202090000_edxso_core_schema.sql` — 9 tables, constraints, indexes
- `20261202100000_edxso_rls_policies.sql` — RLS + ownership helper functions
- `20261202110000_edxso_seed_and_retention.sql` — labelled demo seed data

Repositories implemented in `src/server/repositories/supabase/`:

- `SupabaseDiscoveryRunRepository` — create/save/findById/listByWorkspace
- `SupabaseDiscoveredPostRepository` — batch upsert on `(run_id, provider_post_key)`
- `SupabaseCommenterProfileRepository` — upsert on `(workspace_id, identity_key)`
- `SupabasePostCommenterRelationshipRepository` — `createManyIfAbsent`
- `SupabaseProfileAnalysisRepository`, `SupabaseRelevanceScoreRepository`
- `SupabaseExportRepository`, `SupabaseDataSourceRepository`

Gateway extended with `restWithMeta()` for PostgREST `Content-Range` pagination.

Discovery endpoints wired to repositories; return 501 when Supabase not configured,
real data when configured.

## Phase 3 — Run orchestration (done)

`POST /api/v1/discovery` implemented via `AcquisitionService`:

- Validates source mode and dataset/URL intake
- Creates a `running` run, executes within the request budget
- Idempotency key support
- Bounded provider calls with `mapWithConcurrency` and `withTimeout`
- Maps provider records to entities with identity resolution and provenance
- Returns `201` with real counts; failures persist a `failed` run with safe error code

## Phase 4 — Analysis and ranking (next)

1. Prompt/version contract for structured assessment (indicators, confidence,
   evidence quotes); store `inputHash` and model metadata.
2. Groq/NVIDIA adapters behind `LlmProvider`; disabled when keys are absent.
3. Deterministic scoring with stored weights and components; re-ranking on read.
4. `GET /api/v1/discovery/:id/results` returns ranked explanations, or
   `partial` when analysis is incomplete.
5. Never overwrite source facts with model output.

## Prompt 06 — Post Discovery Engine (done)

Post Discovery Engine implemented:

- `src/server/services/post-discovery.service.ts` — full discovery pipeline with relevance validation and five-post selection
- `src/server/domain/value-objects/relevance.ts` — relevance validation value objects
- `src/server/controllers/acquisition.controller.ts` — `POST /api/v1/discovery` uses PostDiscoveryService
- `src/test/server/post-discovery.test.ts` — 22 new tests

Pipeline:

1. Validate and normalise search phrase
2. Load data source and verify post-search capabilities
3. Submit query via provider adapter
4. Paginate results
5. Normalise and validate post metadata (URLs, dates, authors, snippets)
6. Deduplicate by URL/provider ID
7. Relevance validation (keyword-based by default; semantic/LLM optional)
8. Select top five most recent qualifying posts (newest first)
9. Persist runs and posts via existing repositories
10. Return structured results with completion status and warnings

## Prompt 07 — Commenter Extraction Engine (done)

Commenter Extraction Engine implemented:

- `src/server/services/commenter-extraction.service.ts` — full commenter extraction pipeline with pagination, identity resolution, deduplication, and relationship persistence
- `src/server/services/commenter-extraction.service.ts` — `CommenterExtractionService` orchestrates extraction across all discovered posts in a run
- `src/server/controllers/discovery.controller.ts` — `POST /api/v1/discovery/:id/commenters/extract` triggers extraction; `GET /api/v1/discovery/:id/commenters` returns commenters with post associations; `GET /api/v1/discovery/:id` includes commenter extraction summary
- `src/server/controllers/acquisition.controller.ts` — same endpoints under `/api/v1/acquisition/discovery/`
- `src/server/routes/discovery.routes.ts` — routes wired for commenter extraction
- `src/server/routes/acquisition.routes.ts` — routes wired for commenter extraction
- `src/server/container.ts` — `CommenterExtractionService` instantiated and registered in `AppContainer`
- `src/test/server/commenter-extraction.test.ts` — 13 new tests

Pipeline:

1. Load discovered posts for the discovery run (full pagination)
2. Verify commenter-extraction capability of the selected provider
3. Request commenters for each post with provider pagination (bounded concurrency)
4. Validate and normalise commenter records (resolveCommenterIdentity)
5. Resolve profile identity (URL > provider ID > provisional; never name-only)
6. Deduplicate profiles across posts (in-memory Map + identity keys)
7. Create or update profile records safely (fill-missing-only upsertMany)
8. Persist every post-commenter relationship (idempotent createManyIfAbsent)
9. Record extraction status and completeness per post and per run
10. Return aggregated extraction results

Identity priority:
1. Stable authorised external profile ID (canonical LinkedIn URL)
2. Canonical LinkedIn profile URL (normalised)
3. Permitted provider-specific stable identifier
4. Provisional name+organisation key (last resort, never destructive)

Key guarantees:
- One canonical profile record per commenter, multiple post associations preserved
- Deduplication never removes post-commenter relationships
- Partial extraction is never labeled complete
- Missing values preserved as null; nothing inferred
- All provider-specific operations stay inside provider adapters

## Prompt 08 — Profile Enrichment & Normalisation Engine (done)

Profile Enrichment Engine implemented:

- `src/server/domain/value-objects/enrichment.ts` — enrichment value objects (statuses, field provenance, completeness, school-ecosystem evidence, IProfileEnrichmentProvider interface)
- `src/server/services/profile-enrichment.service.ts` — `ProfileEnrichmentService` orchestrates enrichment across all commenter profiles in a run
- `src/server/providers/demo-provider.adapter.ts` — demo provider implements `IProfileEnrichmentProvider` with `[DEMO DATA]` labelled enrichment
- `src/server/domain/interfaces/providers.ts` — `ProviderCapabilities` extended with enrichment-specific fields (`supportedFields`, `authenticationRequired`, `sourceId`, `maxProfilesPerRequest`)
- `src/server/controllers/discovery.controller.ts` — `GET /api/v1/discovery/:id/commenters/:profileId` returns structured profile with completeness and provenance
- `src/server/controllers/acquisition.controller.ts` — same endpoint under `/api/v1/acquisition/discovery/`
- `src/server/routes/discovery.routes.ts` — route wired for commenter profile lookup
- `src/server/routes/acquisition.routes.ts` — route wired for commenter profile lookup
- `src/server/container.ts` — `ProfileEnrichmentService` instantiated and registered in `AppContainer`
- `src/test/server/profile-enrichment.test.ts` — 14 new tests

Pipeline:

1. Retrieve deduplicated commenter profiles for the run (full pagination)
2. Check existing profile completeness; identify missing/outdated fields
3. Skip profiles that are complete and fresh (staleness threshold: 24 hours)
4. Query authorised enrichment provider if configured
5. Validate and normalise returned fields (names, URLs, roles, organisations, locations)
6. Attach field-level provenance (source, original value, normalised value, timestamp, verification status)
7. Merge with existing profile (fill-missing-only; never overwrite better data)
8. Calculate profile completeness percentage (configurable weights)
9. Collect school-ecosystem evidence snippets (no automatic classification)
10. Persist enrichment status and updated profile fields

Identity priority (unchanged from Prompt 07):
1. Canonical LinkedIn profile URL (normalised)
2. Provider-specific stable profile ID
3. Provisional name+organisation key (last resort)

Key guarantees:
- No unauthorised scraping or LinkedIn access
- Never fabricates professional information
- Never infers employment or school relationships without evidence
- Never overwrites reliable data with weaker information
- Missing data is never treated as negative relevance
- Field-level provenance tracks source and verification status
- School-ecosystem evidence is collected but never auto-classified
- Post-commenter relationships are never modified or deleted
- Stale profiles (>24 hours) are re-enriched; complete fresh profiles are skipped

## Prompt 09 — AI Profile Analysis Engine (done)

AI Profile Analysis Engine implemented:

- `src/server/domain/value-objects/ai-analysis.ts` — analysis value objects (statuses, structured output, LLM provider interfaces, embedding provider interfaces, prompt registry contracts)
- `src/server/services/analysis-prompts.ts` — versioned prompt registry (v1 system prompt + user prompt builder)
- `src/server/services/analysis-schema.ts` — Zod validation schema for structured LLM output
- `src/server/services/profile-analysis.service.ts` — `ProfileAnalysisService` orchestrates analysis pipeline with caching, fallback, and persistence
- `src/server/providers/groq-llm.adapter.ts` — Groq LLM adapter (primary provider) with JSON mode
- `src/server/providers/nvidia-llm.adapter.ts` — NVIDIA NIM LLM adapter (fallback provider)
- `src/server/providers/embedding-provider.ts` — Embedding provider interface + no-op fallback
- `src/server/config/env.ts` — `AiConfig` extended with `embedding` configuration
- `src/server/controllers/discovery.controller.ts` — `POST /:id/analyse` and `GET /:id/analysis` endpoints
- `src/server/controllers/acquisition.controller.ts` — same endpoints under `/acquisition/` prefix
- `src/server/routes/discovery.routes.ts` — routes wired for analysis endpoints
- `src/server/routes/acquisition.routes.ts` — routes wired for analysis endpoints
- `src/server/container.ts` — `ProfileAnalysisService`, GroqLlmAdapter, NvidiaLlmAdapter instantiated and registered
- `src/test/server/profile-analysis.test.ts` — 10 new tests

Pipeline:

1. Retrieve commenter profiles for the run (full pagination)
2. Check existing analyses; skip completed and fresh analyses (staleness: 24 hours)
3. Check in-memory cache by input fingerprint (SHA-256 of profile data + prompt version)
4. Prepare structured analysis input from profile + school-ecosystem evidence
5. Call LLM provider (Groq primary, NVIDIA NIM fallback) with JSON mode
6. Validate structured output against Zod schema
7. Convert validated output to ProfileAssessment
8. Persist analysis via ProfileAnalysisRepository
9. Cache result in memory for subsequent calls
10. Return aggregated results with per-profile status

Key guarantees:
- No keyword-only classification — LLM evaluates context, experience, relationships
- No fabricated professional claims — model works from supplied evidence only
- No unsupported model assumptions — providers verified before use
- No exposed credentials — API keys read from configuration only
- No unnecessary LLM calls — caching by input fingerprint, skip fresh analyses
- Preserve source evidence and provenance — analysis separate from CommenterProfile
- Clearly distinguish LLM classification from embedding similarity
- AI analysis independent of final ranking (Prompt 10)
- Provider fallback: Groq primary, NVIDIA NIM fallback
- Embeddings: no-op when not configured; structured LLM classification used instead

## Phase 6 — Hardening (next)

- Rate limiting and payload size limits at the Worker edge.
- Persisted idempotency records with expiry.
- Correlation between logs, runs and provider calls.
- Contract tests generated from the OpenAPI document.
- UI integration replacing the simulated `setTimeout` pipeline with real API
  polling, keeping the current discovery store shape.
