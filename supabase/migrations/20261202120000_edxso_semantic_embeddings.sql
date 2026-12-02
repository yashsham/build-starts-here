-- ============================================================================
-- EDXSO School Influencer Intelligence — semantic embeddings
-- Migration 4 of 4.
--
-- Design notes:
--   * Embeddings are stored per commenter per run, keyed by input fingerprint
--     for cache invalidation when profile evidence changes.
--   * Vector similarity is computed in application code (cosine similarity)
--     rather than relying on pgvector SQL functions, because the Supabase
--     REST gateway (PostgREST) does not expose vector operators directly.
--   * The table structure is pgvector-compatible so a future migration can
--     add a vector column and index when direct SQL access is available.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- profile_embeddings
-- ---------------------------------------------------------------------------
create table public.profile_embeddings (
  id                  uuid primary key default gen_random_uuid(),
  commenter_id        uuid not null references public.commenter_profiles (id) on delete cascade,
  discovery_run_id    uuid not null references public.discovery_runs (id) on delete cascade,
  model_id            text not null,
  model_provider      text not null,
  dimensions          integer not null,
  input_hash          text not null,
  -- Stored as JSONB array for compatibility with PostgREST REST gateway.
  -- A future migration can replace this with a pgvector vector column.
  vector              jsonb not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint profile_embeddings_run_commenter_unique
    unique (discovery_run_id, commenter_id),
  constraint profile_embeddings_input_hash_not_blank
    check (btrim(input_hash) <> ''),
  constraint profile_embeddings_dimensions_positive
    check (dimensions > 0),
  constraint profile_embeddings_vector_array
    check (jsonb_typeof(vector) = 'array')
);

comment on table public.profile_embeddings is
  'Embedding vectors for commenter profiles, computed via configured embedding provider. Vector similarity computed in application code.';
comment on column public.profile_embeddings.vector is
  'JSONB array of floats. Future migration may replace with pgvector vector type.';

create index profile_embeddings_run_idx
  on public.profile_embeddings (discovery_run_id);

create index profile_embeddings_commenter_idx
  on public.profile_embeddings (commenter_id);

create index profile_embeddings_model_idx
  on public.profile_embeddings (model_provider, model_id);

-- ---------------------------------------------------------------------------
-- target_category_embeddings
-- ---------------------------------------------------------------------------
create table public.target_category_embeddings (
  id                  uuid primary key default gen_random_uuid(),
  category_id         text not null,
  category_label      text not null,
  model_id            text not null,
  model_provider      text not null,
  dimensions          integer not null,
  input_hash          text not null,
  vector              jsonb not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint target_category_embeddings_category_model_unique
    unique (category_id, model_id, input_hash),
  constraint target_category_embeddings_input_hash_not_blank
    check (btrim(input_hash) <> ''),
  constraint target_category_embeddings_dimensions_positive
    check (dimensions > 0),
  constraint target_category_embeddings_vector_array
    check (jsonb_typeof(vector) = 'array')
);

comment on table public.target_category_embeddings is
  'Embedding vectors for target professional categories, used for semantic comparison against profile embeddings.';

create index target_category_embeddings_category_idx
  on public.target_category_embeddings (category_id);

-- Note: updated_at columns default to now() on insert. No database trigger
-- is used to avoid PL/pgSQL semicolon-splitting issues in the SQL Editor.
