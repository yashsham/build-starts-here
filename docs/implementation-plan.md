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

## Phase 6 — Hardening (next)

- Rate limiting and payload size limits at the Worker edge.
- Persisted idempotency records with expiry.
- Correlation between logs, runs and provider calls.
- Contract tests generated from the OpenAPI document.
- UI integration replacing the simulated `setTimeout` pipeline with real API
  polling, keeping the current discovery store shape.
