-- ============================================================================
-- EDXSO School Influencer Intelligence — core schema
-- Migration 1 of 3.
--
-- Design notes (see docs/database.md for the full rationale):
--   * One discovery run owns its posts. Repeated runs therefore keep their own
--     retrieval evidence instead of overwriting an earlier run's provenance.
--   * Profiles are workspace-scoped and deduplicated on
--     (workspace_id, identity_key). A profile may be referenced by many posts
--     and by many discovery runs.
--   * post_commenter_relationships is the join that must survive profile
--     deduplication. Its FK to commenter_profiles is ON DELETE RESTRICT so a
--     merge has to re-point associations explicitly instead of silently
--     deleting them.
--   * A relationship can only reference a post from its own run: the composite
--     FK (post_id, discovery_run_id) -> discovered_posts (id, run_id) enforces
--     this at the database level.
--   * Status/kind columns use text + CHECK instead of enums. Adding a new
--     status is then a plain CHECK replacement instead of an ALTER TYPE that
--     cannot be used in the same transaction.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- data_sources
-- ---------------------------------------------------------------------------
create table public.data_sources (
  id                text primary key,
  provider_name     text not null,
  provider_type     text not null,
  display_name      text not null,
  description       text not null default '',
  connection_status text not null,
  capabilities      jsonb not null default '{}'::jsonb,
  configuration     jsonb not null default '{}'::jsonb,
  compliance_note   text not null default '',
  last_checked_at   timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  constraint data_sources_provider_type_valid check (
    provider_type in ('demo', 'upload', 'manual_urls', 'licensed_provider')
  ),
  constraint data_sources_connection_status_valid check (
    connection_status in ('available', 'not_configured', 'configured_unverified', 'unavailable')
  ),
  constraint data_sources_provider_name_not_blank check (btrim(provider_name) <> ''),
  constraint data_sources_display_name_not_blank check (btrim(display_name) <> ''),
  -- configuration is metadata only: never credentials or tokens.
  constraint data_sources_configuration_object check (jsonb_typeof(configuration) = 'object'),
  constraint data_sources_capabilities_object check (jsonb_typeof(capabilities) = 'object')
);

comment on table public.data_sources is
  'Provider/source configuration and honest capability state. No secrets.';
comment on column public.data_sources.configuration is
  'Non-secret configuration metadata (endpoint host, model, dataset label).';

create index data_sources_type_status_idx
  on public.data_sources (provider_type, connection_status);

-- ---------------------------------------------------------------------------
-- discovery_runs
-- ---------------------------------------------------------------------------
create table public.discovery_runs (
  id                   uuid primary key default gen_random_uuid(),
  workspace_id         text not null,
  -- Null until Supabase Auth is enabled. See docs/database.md ownership model.
  user_id              uuid references auth.users (id) on delete set null,
  search_phrase        text not null,
  status               text not null default 'queued',
  source_id            text not null references public.data_sources (id) on delete restrict,
  requested_post_limit integer not null default 25,
  idempotency_key      text,
  -- Denormalised counters for list views. Authoritative rows live in the
  -- child tables; edxso_persist_discovery_batch() refreshes these.
  post_count           integer not null default 0,
  commenter_count      integer not null default 0,
  relationship_count   integer not null default 0,
  error_summary        jsonb,
  metadata             jsonb not null default '{}'::jsonb,
  started_at           timestamptz,
  completed_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),

  constraint discovery_runs_status_valid check (
    status in ('queued', 'running', 'completed', 'partial', 'failed', 'blocked')
  ),
  constraint discovery_runs_phrase_length check (char_length(btrim(search_phrase)) between 1 and 500),
  constraint discovery_runs_requested_limit_range check (requested_post_limit between 1 and 1000),
  constraint discovery_runs_post_count_non_negative check (post_count >= 0),
  constraint discovery_runs_commenter_count_non_negative check (commenter_count >= 0),
  constraint discovery_runs_relationship_count_non_negative check (relationship_count >= 0),
  constraint discovery_runs_idempotency_key_not_blank check (
    idempotency_key is null or btrim(idempotency_key) <> ''
  ),
  constraint discovery_runs_error_summary_object check (
    error_summary is null or jsonb_typeof(error_summary) = 'object'
  ),
  constraint discovery_runs_metadata_object check (jsonb_typeof(metadata) = 'object'),
  constraint discovery_runs_completed_after_started check (
    completed_at is null or started_at is null or completed_at >= started_at
  )
);

comment on table public.discovery_runs is
  'One execution of the discovery pipeline for one phrase and one source.';
comment on column public.discovery_runs.user_id is
  'Owner when Supabase Auth is enabled. Null in the current unauthenticated build.';
comment on column public.discovery_runs.metadata is
  'Non-PII run metadata, e.g. {"dataset":"demo"} or provider request ids.';

create index discovery_runs_workspace_created_idx
  on public.discovery_runs (workspace_id, created_at desc);

create index discovery_runs_workspace_phrase_created_idx
  on public.discovery_runs (workspace_id, search_phrase, created_at desc);

create index discovery_runs_active_idx
  on public.discovery_runs (workspace_id, status)
  where status in ('queued', 'running');

create unique index discovery_runs_idempotency_unique
  on public.discovery_runs (workspace_id, idempotency_key)
  where idempotency_key is not null;

create index discovery_runs_source_idx
  on public.discovery_runs (source_id, created_at desc);

-- ---------------------------------------------------------------------------
-- discovered_posts
-- ---------------------------------------------------------------------------
create table public.discovered_posts (
  id                  uuid primary key default gen_random_uuid(),
  run_id              uuid not null references public.discovery_runs (id) on delete cascade,
  source_id           text not null references public.data_sources (id) on delete restrict,
  external_post_id    text,
  post_url            text,
  author_name         text,
  author_profile_url  text,
  published_at        timestamptz,
  content_snippet     text,
  matched_phrase      text not null,
  extraction_status   text not null default 'pending',
  -- {sourceKind, providerId, retrievedAt, extractionMethod, evidenceRefs}
  provenance          jsonb not null default '{}'::jsonb,
  -- A reference to the raw payload (request id, file row, URL). Never a full
  -- scraped profile dump.
  raw_source_reference jsonb not null default '{}'::jsonb,
  -- Stable dedupe key inside a run: provider id when present, URL otherwise.
  provider_post_key   text generated always as (
    coalesce(nullif(btrim(external_post_id), ''), nullif(btrim(post_url), ''))
  ) stored,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint discovered_posts_identity_present check (
    coalesce(nullif(btrim(external_post_id), ''), nullif(btrim(post_url), '')) is not null
  ),
  constraint discovered_posts_extraction_status_valid check (
    extraction_status in ('pending', 'partial', 'complete', 'failed')
  ),
  constraint discovered_posts_matched_phrase_not_blank check (btrim(matched_phrase) <> ''),
  constraint discovered_posts_provenance_object check (jsonb_typeof(provenance) = 'object'),
  constraint discovered_posts_raw_reference_object check (
    jsonb_typeof(raw_source_reference) = 'object'
  ),
  -- Nulls do not collide in a unique constraint, so this behaves like a
  -- partial unique index while remaining a valid PostgREST on_conflict target.
  constraint discovered_posts_run_identity_unique unique (run_id, provider_post_key),
  -- Target for composite FKs from run manifests and relationships.
  constraint discovered_posts_id_run_unique unique (id, run_id)
);

comment on table public.discovered_posts is
  'A post that matched a run phrase. Posts are run-scoped so each run keeps its own provenance.';
comment on column public.discovered_posts.provider_post_key is
  'Generated dedupe key: external_post_id, falling back to post_url.';
comment on column public.discovered_posts.raw_source_reference is
  'Pointer to the source payload, not the payload itself.';

create index discovered_posts_run_published_idx
  on public.discovered_posts (run_id, published_at desc);

create index discovered_posts_source_published_idx
  on public.discovered_posts (source_id, published_at desc);

create index discovered_posts_run_extraction_idx
  on public.discovered_posts (run_id, extraction_status);

-- ---------------------------------------------------------------------------
-- discovery_run_posts — per-run manifest (discovery order + extraction state)
-- ---------------------------------------------------------------------------
create table public.discovery_run_posts (
  discovery_run_id  uuid not null,
  post_id           uuid not null,
  discovery_order   integer not null,
  extraction_status text not null default 'pending',
  discovered_at     timestamptz not null default now(),

  constraint discovery_run_posts_pkey primary key (discovery_run_id, post_id),
  constraint discovery_run_posts_order_unique unique (discovery_run_id, discovery_order),
  constraint discovery_run_posts_order_non_negative check (discovery_order >= 0),
  constraint discovery_run_posts_extraction_status_valid check (
    extraction_status in ('pending', 'partial', 'complete', 'failed')
  ),
  -- The manifest can only reference a post that belongs to the same run.
  constraint discovery_run_posts_post_belongs_to_run foreign key (post_id, discovery_run_id)
    references public.discovered_posts (id, run_id) on delete cascade
);

comment on table public.discovery_run_posts is
  'Ordered manifest of the posts a run discovered, with per-link extraction state.';

-- ---------------------------------------------------------------------------
-- commenter_profiles
-- ---------------------------------------------------------------------------
create table public.commenter_profiles (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          text not null,
  source_id             text not null references public.data_sources (id) on delete restrict,
  -- Priority order: url:<canonical LinkedIn URL> -> provider:<id> -> provisional:<name|org>
  identity_key          text not null,
  identity_kind         text not null,
  external_profile_id   text,
  canonical_profile_url text,
  full_name             text,
  headline              text,
  job_title             text,
  organisation          text,  location              text,
  -- Minimal extras only (seniority label, provider flags). Never raw HTML or
  -- a full scraped profile dump.
  profile_metadata      jsonb not null default '{}'::jsonb,
  provenance            jsonb not null default '{}'::jsonb,
  first_seen_at         timestamptz not null default now(),
  last_seen_at          timestamptz not null default now(),
  last_enriched_at      timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint commenter_profiles_identity_unique unique (workspace_id, identity_key),
  constraint commenter_profiles_identity_key_not_blank check (btrim(identity_key) <> ''),
  constraint commenter_profiles_identity_kind_valid check (
    identity_kind in ('canonical_url', 'provider_id', 'provisional')
  ),
  constraint commenter_profiles_identity_key_prefix check (
    (identity_kind = 'canonical_url' and identity_key like 'url:%' and canonical_profile_url is not null)
    or (identity_kind = 'provider_id' and identity_key like 'provider:%')
    or (identity_kind = 'provisional' and identity_key like 'provisional:%')
  ),
  constraint commenter_profiles_last_seen_after_first check (last_seen_at >= first_seen_at),
  constraint commenter_profiles_metadata_object check (jsonb_typeof(profile_metadata) = 'object'),
  constraint commenter_profiles_provenance_object check (jsonb_typeof(provenance) = 'object')
);

comment on table public.commenter_profiles is
  'Workspace-scoped canonical profile. Professional facts only; AI output lives elsewhere.';
comment on column public.commenter_profiles.identity_key is
  'Dedupe key: url:<canonical url>, provider:<id> or provisional:<name|org>.';
comment on column public.commenter_profiles.profile_metadata is
  'Minimal non-PII extras. Do not store raw scraped profiles.';

-- A canonical URL may only map to one profile per workspace, even if a bug
-- produced a second identity key.
create unique index commenter_profiles_workspace_url_unique
  on public.commenter_profiles (workspace_id, canonical_profile_url)
  where canonical_profile_url is not null;

create index commenter_profiles_source_idx
  on public.commenter_profiles (source_id);

-- ---------------------------------------------------------------------------
-- post_commenter_relationships
-- ---------------------------------------------------------------------------
create table public.post_commenter_relationships (
  id                uuid primary key default gen_random_uuid(),
  post_id           uuid not null,
  commenter_id      uuid not null references public.commenter_profiles (id) on delete restrict,
  discovery_run_id  uuid not null,
  source_id         text not null references public.data_sources (id) on delete restrict,
  comment_count     integer not null default 1,
  first_comment_at  timestamptz,
  last_comment_at   timestamptz,
  extraction_status text not null default 'pending',
  -- {commentId, sourceUrl, ...} for the comment(s) that produced this link.
  source_reference  jsonb not null default '{}'::jsonb,
  evidence          jsonb not null default '[]'::jsonb,
  provenance        jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  -- One association per (post, commenter). Repeated comments aggregate into
  -- comment_count/evidence instead of creating duplicate links.
  constraint post_commenter_relationships_unique unique (post_id, commenter_id),
  constraint post_commenter_relationships_count_non_negative check (comment_count >= 0),
  constraint post_commenter_relationships_extraction_status_valid check (
    extraction_status in ('pending', 'partial', 'complete', 'failed')
  ),
  constraint post_commenter_relationships_evidence_array check (jsonb_typeof(evidence) = 'array'),
  constraint post_commenter_relationships_source_reference_object check (
    jsonb_typeof(source_reference) = 'object'
  ),
  constraint post_commenter_relationships_provenance_object check (
    jsonb_typeof(provenance) = 'object'
  ),
  constraint post_commenter_relationships_comment_window check (
    first_comment_at is null or last_comment_at is null or last_comment_at >= first_comment_at
  ),
  -- The relationship's run must be the run that owns the post. This prevents a
  -- run from claiming another run's post (and therefore its provenance).
  constraint post_commenter_relationships_post_in_run foreign key (post_id, discovery_run_id)
    references public.discovered_posts (id, run_id) on delete cascade
);

comment on table public.post_commenter_relationships is
  'Join between a post and a commenter. Must survive every profile deduplication.';
comment on column public.post_commenter_relationships.extraction_status is
  'Failed/partial rows are kept on purpose; never silently drop incomplete extraction.';

create index post_commenter_relationships_commenter_run_idx
  on public.post_commenter_relationships (commenter_id, discovery_run_id);

create index post_commenter_relationships_run_extraction_idx
  on public.post_commenter_relationships (discovery_run_id, extraction_status);

create index post_commenter_relationships_source_idx
  on public.post_commenter_relationships (source_id);

-- ---------------------------------------------------------------------------
-- profile_analyses
-- ---------------------------------------------------------------------------
create table public.profile_analyses (
  id                        uuid primary key default gen_random_uuid(),
  commenter_id              uuid not null references public.commenter_profiles (id) on delete cascade,
  discovery_run_id          uuid not null references public.discovery_runs (id) on delete cascade,
  analysis_status           text not null default 'pending',
  -- Full ProfileAssessment object: {schoolEcosystemRelevant, decisionAuthority,
  -- schoolEcosystemRelevance, confidence, indicators, rationale, evidence}.
  assessment                jsonb,
  -- Model-written professional context summary, kept separate from source facts.
  professional_context      jsonb not null default '{}'::jsonb,
  school_ecosystem_indicators jsonb generated always as (
    coalesce(assessment -> 'indicators', '[]'::jsonb)
  ) stored,
  evidence                  jsonb generated always as (
    coalesce(assessment -> 'evidence', '[]'::jsonb)
  ) stored,
  analysis_provider         text,
  model_name                text,
  prompt_version            text,
  input_hash                text not null,
  confidence                text,
  error                     jsonb,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  completed_at              timestamptz,

  constraint profile_analyses_run_commenter_unique unique (discovery_run_id, commenter_id),
  constraint profile_analyses_status_valid check (
    analysis_status in ('pending', 'completed', 'failed', 'skipped')
  ),
  constraint profile_analyses_confidence_valid check (
    confidence is null or confidence in ('low', 'medium', 'high')
  ),
  constraint profile_analyses_assessment_object check (
    assessment is null or jsonb_typeof(assessment) = 'object'
  ),
  constraint profile_analyses_context_object check (jsonb_typeof(professional_context) = 'object'),
  constraint profile_analyses_error_object check (error is null or jsonb_typeof(error) = 'object'),
  constraint profile_analyses_input_hash_not_blank check (btrim(input_hash) <> '')
);

comment on table public.profile_analyses is
  'Model assessment for one commenter in one run. Separate from source facts so it can be re-run.';
comment on column public.profile_analyses.school_ecosystem_indicators is
  'Generated from assessment->indicators; queryable without duplicating writes.';
comment on column public.profile_analyses.evidence is
  'Generated from assessment->evidence; each entry cites a field, quote and source URL.';

create index profile_analyses_run_status_idx
  on public.profile_analyses (discovery_run_id, analysis_status);

create index profile_analyses_commenter_input_idx
  on public.profile_analyses (commenter_id, input_hash);

-- ---------------------------------------------------------------------------
-- relevance_scores
-- ---------------------------------------------------------------------------
create table public.relevance_scores (
  id               uuid primary key default gen_random_uuid(),
  commenter_id     uuid not null references public.commenter_profiles (id) on delete cascade,
  discovery_run_id uuid not null references public.discovery_runs (id) on delete cascade,
  analysis_id      uuid references public.profile_analyses (id) on delete set null,
  overall_score    numeric(5, 2) not null,
  -- {components: {...}, weights: {...}} so ranking stays explainable.
  score_breakdown  jsonb not null default '{}'::jsonb,
  explanation      text not null default '',
  ranking_version  text not null,
  evidence_strength text not null default 'unknown',
  confidence       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint relevance_scores_run_commenter_unique unique (discovery_run_id, commenter_id),
  constraint relevance_scores_range check (overall_score >= 0 and overall_score <= 100),
  constraint relevance_scores_breakdown_object check (jsonb_typeof(score_breakdown) = 'object'),
  constraint relevance_scores_evidence_strength_valid check (
    evidence_strength in ('unknown', 'weak', 'moderate', 'strong')
  ),
  constraint relevance_scores_confidence_valid check (
    confidence is null or confidence in ('low', 'medium', 'high')
  ),
  constraint relevance_scores_ranking_version_not_blank check (btrim(ranking_version) <> '')
);

comment on table public.relevance_scores is
  'Explainable ranking output. Rank is derived at read time; no stored positions.';

create index relevance_scores_run_rank_idx
  on public.relevance_scores (discovery_run_id, ranking_version, overall_score desc);

create index relevance_scores_analysis_idx
  on public.relevance_scores (analysis_id);

-- ---------------------------------------------------------------------------
-- export_records
-- ---------------------------------------------------------------------------
create table public.export_records (
  id               uuid primary key default gen_random_uuid(),
  discovery_run_id uuid not null references public.discovery_runs (id) on delete cascade,
  export_format    text not null,
  export_status    text not null default 'queued',
  requested_by     uuid references auth.users (id) on delete set null,
  requested_at     timestamptz not null default now(),
  completed_at     timestamptz,
  metadata         jsonb not null default '{}'::jsonb,
  error_summary    jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint export_records_format_valid check (export_format in ('csv', 'json')),
  constraint export_records_status_valid check (
    export_status in ('queued', 'processing', 'completed', 'failed')
  ),
  constraint export_records_metadata_object check (jsonb_typeof(metadata) = 'object'),
  constraint export_records_error_object check (
    error_summary is null or jsonb_typeof(error_summary) = 'object'
  ),
  constraint export_records_completed_after_requested check (
    completed_at is null or completed_at >= requested_at
  )
);

comment on table public.export_records is
  'Requested exports of a run. Metadata stores filters/row counts, not the file contents.';

create index export_records_run_requested_idx
  on public.export_records (discovery_run_id, requested_at desc);

create index export_records_pending_idx
  on public.export_records (export_status, requested_at)
  where export_status in ('queued', 'processing');

-- Note: updated_at columns default to now() on insert. The application layer
-- sets updated_at explicitly on updates; no database trigger is used to avoid
-- PL/pgSQL semicolon-splitting issues in the SQL Editor.
