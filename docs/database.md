# Database — EDXSO School Influencer Intelligence

This document describes the Supabase PostgreSQL schema for the discovery and
influence-intelligence persistence layer (Prompt 04). The schema lives in
`supabase/migrations/` as version-controlled SQL and is applied to the managed
Supabase project. Application code reaches it exclusively over HTTPS through
the PostgREST gateway (`src/server/repositories/supabase/supabase-rest.gateway.ts`);
Cloudflare Workers cannot open raw Postgres sockets.

## Migration files

| File                                                              | Contents                                                    |
| ----------------------------------------------------------------- | ----------------------------------------------------------- |
| `supabase/migrations/20261202090000_edxso_core_schema.sql`        | Tables, keys, constraints, indexes, `updated_at` triggers.  |
| `supabase/migrations/20261202100000_edxso_rls_policies.sql`       | Row-level security and ownership helper functions/policies. |
| `supabase/migrations/20261202110000_edxso_seed_and_retention.sql` | Labelled development seed data + retention helper.          |

Migrations must be applied in numeric order. They are idempotent where
practical (`on conflict do nothing` for seed data, `create or replace` for
functions).

## Tables

| Table                          | Purpose                                                                                               |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `data_sources`                 | Provider/source configuration and honest capability state. No secrets.                                |
| `discovery_runs`               | One execution of the discovery pipeline (one phrase, one source). Denormalised counts for list views. |
| `discovered_posts`             | Posts matching a run phrase. Run-scoped so repeated runs keep their own provenance.                   |
| `discovery_run_posts`          | Ordered manifest of a run's posts with per-link extraction state.                                     |
| `commenter_profiles`           | Workspace-scoped canonical profile, professional facts only.                                          |
| `post_commenter_relationships` | Post↔commenter join that survives profile deduplication.                                              |
| `profile_analyses`             | Model assessment per commenter per run (separate from source facts).                                  |
| `relevance_scores`             | Explainable ranking output per commenter per run.                                                     |
| `export_records`               | Requested exports of a run (filters/counts in metadata, not file contents).                           |

## Critical relationship rules (enforced by the database)

- One discovery run → many posts (`discovered_posts.run_id` → `discovery_runs.id`, `ON DELETE CASCADE`).
- One post → many commenters and one commenter → many posts via `post_commenter_relationships`.
- A commenter may appear in many discovery runs (relationship rows are per run).
- Profiles are deduplicated on `(workspace_id, identity_key)`; merging never deletes or rewrites `post_commenter_relationships` (their FK to `commenter_profiles` is `ON DELETE RESTRICT`).
- `post_commenter_relationships` is unique on `(post_id, commenter_id)` — re-running discovery never duplicates links.
- A relationship's `(post_id, discovery_run_id)` references `discovered_posts(id, run_id)`, so a run can only claim posts it owns — run provenance is retained.
- Runs are repeatable: each run keeps its own posts/provenance; nothing is overwritten.
- A LinkedIn URL or external identifier is not required — `provider_post_key` falls back to the post URL, and profiles use a `provisional:` identity key as a last resort.

## Constraints & integrity

- `CHECK` constraints on `status`/`extraction_status`/`analysis_status`/`evidence_strength`/`confidence` columns (text + check rather than enums, so new values can be added in one transaction).
- `overall_score` range `0–100`.
- `completed_at >= started_at` / `completed_at >= requested_at` ordering checks.
- `last_seen_at >= first_seen_at`.
- `last_comment_at >= first_comment_at`.
- `comment_count >= 0`, `post_count/commenter_count/relationship_count >= 0`.
- Non-blank checks on phrase, identity key, ranking version.
- JSON columns validated as objects/arrays where relevant.
- Non-secret-only rule is documented: `configuration` and raw profile dumps must never hold credentials.

## Indexes and query patterns

Every index below serves a concrete access path. Composite indexes support the
most frequent filter + sort combinations.

| Index                                             | Columns                                                                         | Query pattern                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `discovery_runs_workspace_created_idx`            | `(workspace_id, created_at DESC)`                                               | List a workspace's runs, newest first (with pagination). |
| `discovery_runs_workspace_phrase_created_idx`     | `(workspace_id, search_phrase, created_at DESC)`                                | Re-runs of the same phrase for a workspace.              |
| `discovery_runs_active_idx`                       | `(workspace_id, status) WHERE status IN ('queued','running')`                   | In-progress run lookup.                                  |
| `discovery_runs_idempotency_unique`               | `(workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL`             | Idempotent run creation (partial unique index).          |
| `discovery_runs_source_idx`                       | `(source_id, created_at DESC)`                                                  | Runs per source.                                         |
| `discovered_posts_run_published_idx`              | `(run_id, published_at DESC)`                                                   | Posts of a run ordered by publication (post table view). |
| `discovered_posts_source_published_idx`           | `(source_id, published_at DESC)`                                                | Posts per source ordered by publication.                 |
| `discovered_posts_run_extraction_idx`             | `(run_id, extraction_status)`                                                   | Per-run extraction progress dashboard.                   |
| `discovered_posts_run_identity_unique`            | `(run_id, provider_post_key)`                                                   | Dedupe target for batch post upserts.                    |
| `commenter_profiles_identity_unique`              | `(workspace_id, identity_key)`                                                  | Profile dedupe on upsert.                                |
| `commenter_profiles_workspace_url_unique`         | `(workspace_id, canonical_profile_url) WHERE canonical_profile_url IS NOT NULL` | One canonical URL per workspace.                         |
| `commenter_profiles_source_idx`                   | `(source_id)`                                                                   | Profiles per source.                                     |
| `post_commenter_relationships_unique`             | `(post_id, commenter_id)`                                                       | Idempotent relationship creation.                        |
| `post_commenter_relationships_commenter_run_idx`  | `(commenter_id, discovery_run_id)`                                              | Commenter's activity in a run.                           |
| `post_commenter_relationships_run_extraction_idx` | `(discovery_run_id, extraction_status)`                                         | Relationship extraction progress per run.                |
| `profile_analyses_run_status_idx`                 | `(discovery_run_id, analysis_status)`                                           | Analysis completion per run.                             |
| `profile_analyses_commenter_input_idx`            | `(commenter_id, input_hash)`                                                    | Re-detection of identical analysis input.                |
| `relevance_scores_run_rank_idx`                   | `(discovery_run_id, ranking_version, overall_score DESC)`                       | Ranked results per run (score desc).                     |
| `relevance_scores_analysis_idx`                   | `(analysis_id)`                                                                 | Score for a given analysis.                              |
| `export_records_run_requested_idx`                | `(discovery_run_id, requested_at DESC)`                                         | Export history for a run.                                |
| `export_records_pending_idx`                      | `(export_status, requested_at) WHERE status IN ('queued','processing')`         | Export worker queue.                                     |
| `data_sources_type_status_idx`                    | `(provider_type, connection_status)`                                            | Source listing by type/status.                           |

`discovered_posts.id, run_id` and `discovered_posts.run_identity_unique` also
serve as composite foreign-key targets for `discovery_run_posts` and
`post_commenter_relationships`.

## Row-level security & ownership

RLS is enabled on all user-owned tables. Auth is optional today:

- **Supabase Auth not enabled** (current build): ownership helper functions
  short-circuit to `true`, so whoever holds the service-role key can read/write.
  The gateway still enforces application-level `workspace_id` scoping.
- **Supabase Auth enabled**: policies restrict users to their own discovery runs
  and records reachable through them (`discovery_runs.user_id = auth.uid()`).
  Runs created before auth was enabled (`user_id IS NULL`) are readable by any
  authenticated caller but still subject to workspace rules.

All service-side writes use the service-role key, which bypasses RLS — it must
never be exposed to the frontend. See `docs/backend-setup.md` for the secrets
policy (`SUPABASE_SERVICE_ROLE_KEY` is server-only).

## Retention & deletion

`public.edxso_retention_delete_run(p_run_id, p_retention_days DEFAULT 365)` removes
a run older than the cutoff. `ON DELETE CASCADE` removes its posts, run-post
manifest rows, profile analyses, relevance scores and export records. Profiles
shared with other runs survive because `post_commenter_relationships.commenter_id`
is `ON DELETE RESTRICT`.

## Application layer

Repositories live in `src/server/repositories/supabase/` and implement the
domain ports in `src/server/domain/interfaces/repositories.ts`:

- `SupabaseDiscoveryRunRepository`
- `SupabaseDiscoveredPostRepository` (batch upsert on `run_id, provider_post_key`)
- `SupabaseCommenterProfileRepository` (upsert on `workspace_id, identity_key`, fill-missing-only)
- `SupabasePostCommenterRelationshipRepository` (`createManyIfAbsent`, idempotent on `post_id, commenter_id`)
- `SupabaseProfileAnalysisRepository`
- `SupabaseRelevanceScoreRepository`
- `SupabaseExportRepository`
- `SupabaseDataSourceRepository`

They are wired into `AppContainer` via `createRepositories(gateway)`.

## Migrations & Supabase setup

1. Provision a Supabase project.
2. Apply the migrations in order through the Supabase SQL editor (or the Lovable
   editor when connected — per `AGENTS.md`, schema changes for the Lovable-managed
   project should be requested through Lovable rather than hand-editing once the
   managed database is provisioned):
   ```sql
   -- apply 20261202090000_edxso_core_schema.sql
   -- apply 20261202100000_edxso_rls_policies.sql
   -- apply 20261202110000_edxso_seed_and_retention.sql (development only)
   ```
3. Set server-side secrets (never commit them):
   - `SUPABASE_URL` — `https://<project-ref>.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` — server-only, required for writes (production)
   - `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_ANON_KEY` — optional, for health probes
4. Configure the app (`copy .dev.vars.example .dev.vars` locally) and run
   `npm run dev`, then smoke-check `http://localhost:8080/api/v1/health`.

The seed migration inserts clearly-labelled `[DEMO DATA]` records (source
`demo-dataset`, run `K12 B2B Sales`) for development only. They must never be
presented as live LinkedIn data or loaded into production.

## TypeScript types

Row shapes and mappers live in `src/server/domain/db-types.ts` (`Db*`
interfaces, `to*` / `*ToDb` mappers, `toPaginated`, `parseContentRange`). Domain
entities remain free of database concerns; the repository layer translates
between them.
