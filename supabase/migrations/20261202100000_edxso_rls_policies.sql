-- ============================================================================
-- EDXSO School Influencer Intelligence — RLS & ownership
-- Migration 2 of 3.
--
-- Applies Row-Level Security and ownership helper functions on every
-- user-owned table. Functions are created BEFORE policies because policies
-- reference them in USING / WITH CHECK clauses.
--
-- All helper functions use LANGUAGE sql (single expression body) so there are
-- no internal semicolons. Run this entire file as one batch.
--
-- Auth is optional today:
--   * Supabase Auth NOT enabled  -> ownership disabled, policies short-circuit,
--     full read/write access for whoever holds the service-role key.
--   * Supabase Auth enabled        -> strict ownership: users only touch their
--     own discovery runs and records reachable through them.
--
-- All service-side writes use the service-role key which BYPASSES RLS.
-- ============================================================================

-- 1. Enable RLS on every user-owned table
alter table public.data_sources         enable row level security;
alter table public.discovery_runs       enable row level security;
alter table public.discovered_posts     enable row level security;
alter table public.discovery_run_posts  enable row level security;
alter table public.commenter_profiles   enable row level security;
alter table public.post_commenter_relationships enable row level security;
alter table public.profile_analyses     enable row level security;
alter table public.relevance_scores     enable row level security;
alter table public.export_records       enable row level security;

-- 2. Helper functions (LANGUAGE sql — single expression, no internal semicolons)

create or replace function public.edxso_auth_available()
returns boolean
language sql
stable
as $$
  select exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'auth' and c.relname = 'users'
  ) and auth.uid() is not null
$$;

create or replace function public.edxso_owns_run(run_id uuid)
returns boolean
language sql
stable
as $$
  select case
    when not public.edxso_auth_available() then true
    when not exists (select 1 from public.discovery_runs dr where dr.id = run_id) then false
    when (select dr.user_id from public.discovery_runs dr where dr.id = run_id) is null then true
    else (select dr.user_id from public.discovery_runs dr where dr.id = run_id) = auth.uid()
  end
$$;

create or replace function public.edxso_owns_post(post_id uuid)
returns boolean
language sql
stable
as $$
  select case
    when not public.edxso_auth_available() then true
    when not exists (select 1 from public.discovered_posts dp where dp.id = post_id) then false
    else public.edxso_owns_run((select dp.run_id from public.discovered_posts dp where dp.id = post_id))
  end
$$;

create or replace function public.edxso_owns_commenter(commenter_id uuid)
returns boolean
language sql
stable
as $$
  select case
    when not public.edxso_auth_available() then true
    when not exists (
      select 1 from public.post_commenter_relationships pcr
      join public.discovery_runs dr on dr.id = pcr.discovery_run_id
      where pcr.commenter_id = commenter_id
      limit 1
    ) then false
    else public.edxso_owns_run((
      select dr.id from public.post_commenter_relationships pcr
      join public.discovery_runs dr on dr.id = pcr.discovery_run_id
      where pcr.commenter_id = commenter_id
      limit 1
    ))
  end
$$;

-- 3. RLS policies

create policy data_sources_select_all
  on public.data_sources
  for select
  to public
  using (true);

create policy discovery_runs_select_owned
  on public.discovery_runs
  for select
  using (public.edxso_owns_run(id));

create policy discovery_runs_insert_owned
  on public.discovery_runs
  for insert
  with check (
    public.edxso_owns_run(id)
    or workspace_id = coalesce(
      current_setting('app.current_workspace_id', true),
      workspace_id
    )
  );

create policy discovery_runs_update_owned
  on public.discovery_runs
  for update
  using (public.edxso_owns_run(id))
  with check (public.edxso_owns_run(id));

create policy discovery_runs_delete_owned
  on public.discovery_runs
  for delete
  using (public.edxso_owns_run(id));

create policy discovered_posts_select_owned_run
  on public.discovered_posts
  for select
  using (public.edxso_owns_post(id));

create policy discovered_posts_insert_owned_run
  on public.discovered_posts
  for insert
  with check (
    exists (
      select 1 from public.discovery_runs dr
      where dr.id = run_id and public.edxso_owns_run(dr.id)
    )
  );

create policy discovered_posts_update_owned_run
  on public.discovered_posts
  for update
  using (public.edxso_owns_post(id));

create policy discovered_posts_delete_owned_run
  on public.discovered_posts
  for delete
  using (public.edxso_owns_post(id));

create policy discovery_run_posts_select_owned
  on public.discovery_run_posts
  for select
  using (
    exists (
      select 1 from public.discovered_posts dp
      where dp.id = post_id and dp.run_id = discovery_run_id
        and public.edxso_owns_post(dp.id)
    )
  );

create policy discovery_run_posts_insert_owned
  on public.discovery_run_posts
  for insert
  with check (
    exists (
      select 1 from public.discovered_posts dp
      where dp.id = post_id and dp.run_id = discovery_run_id
        and public.edxso_owns_post(dp.id)
    )
  );

create policy discovery_run_posts_update_owned
  on public.discovery_run_posts
  for update
  using (
    exists (
      select 1 from public.discovered_posts dp
      where dp.id = post_id and dp.run_id = discovery_run_id
        and public.edxso_owns_post(dp.id)
    )
  );

create policy discovery_run_posts_delete_owned
  on public.discovery_run_posts
  for delete
  using (
    exists (
      select 1 from public.discovered_posts dp
      where dp.id = post_id and dp.run_id = discovery_run_id
        and public.edxso_owns_post(dp.id)
    )
  );

create policy commenter_profiles_select_owned
  on public.commenter_profiles
  for select
  using (public.edxso_owns_commenter(id));

create policy commenter_profiles_insert_owned
  on public.commenter_profiles
  for insert
  with check (
    workspace_id = coalesce(
      current_setting('app.current_workspace_id', true),
      workspace_id
    )
  );

create policy commenter_profiles_update_owned
  on public.commenter_profiles
  for update
  using (public.edxso_owns_commenter(id));

create policy commenter_profiles_delete_owned
  on public.commenter_profiles
  for delete
  using (public.edxso_owns_commenter(id));

create policy post_commenter_relationships_select_owned
  on public.post_commenter_relationships
  for select
  using (
    exists (
      select 1 from public.discovered_posts dp
      where dp.id = post_id and public.edxso_owns_post(dp.id)
    )
  );

create policy post_commenter_relationships_insert_owned
  on public.post_commenter_relationships
  for insert
  with check (
    exists (
      select 1 from public.discovered_posts dp
      where dp.id = post_id and dp.run_id = discovery_run_id
        and public.edxso_owns_post(dp.id)
    )
  );

create policy post_commenter_relationships_update_owned
  on public.post_commenter_relationships
  for update
  using (
    exists (
      select 1 from public.discovered_posts dp
      where dp.id = post_id and public.edxso_owns_post(dp.id)
    )
  );

create policy post_commenter_relationships_delete_owned
  on public.post_commenter_relationships
  for delete
  using (
    exists (
      select 1 from public.discovered_posts dp
      where dp.id = post_id and public.edxso_owns_post(dp.id)
    )
  );

create policy profile_analyses_select_owned
  on public.profile_analyses
  for select
  using (
    public.edxso_owns_run(discovery_run_id)
    and public.edxso_owns_commenter(commenter_id)
  );

create policy profile_analyses_insert_owned
  on public.profile_analyses
  for insert
  with check (
    public.edxso_owns_run(discovery_run_id)
    and public.edxso_owns_commenter(commenter_id)
  );

create policy profile_analyses_update_owned
  on public.profile_analyses
  for update
  using (
    public.edxso_owns_run(discovery_run_id)
    and public.edxso_owns_commenter(commenter_id)
  );

create policy profile_analyses_delete_owned
  on public.profile_analyses
  for delete
  using (
    public.edxso_owns_run(discovery_run_id)
    and public.edxso_owns_commenter(commenter_id)
  );

create policy relevance_scores_select_owned
  on public.relevance_scores
  for select
  using (
    public.edxso_owns_run(discovery_run_id)
    and public.edxso_owns_commenter(commenter_id)
  );

create policy relevance_scores_insert_owned
  on public.relevance_scores
  for insert
  with check (
    public.edxso_owns_run(discovery_run_id)
    and public.edxso_owns_commenter(commenter_id)
  );

create policy relevance_scores_update_owned
  on public.relevance_scores
  for update
  using (
    public.edxso_owns_run(discovery_run_id)
    and public.edxso_owns_commenter(commenter_id)
  );

create policy relevance_scores_delete_owned
  on public.relevance_scores
  for delete
  using (
    public.edxso_owns_run(discovery_run_id)
    and public.edxso_owns_commenter(commenter_id)
  );

create policy export_records_select_owned
  on public.export_records
  for select
  using (public.edxso_owns_run(discovery_run_id));

create policy export_records_insert_owned
  on public.export_records
  for insert
  with check (
    public.edxso_owns_run(discovery_run_id)
    and requested_by = coalesce(auth.uid(), requested_by)
  );

create policy export_records_update_owned
  on public.export_records
  for update
  using (public.edxso_owns_run(discovery_run_id));

create policy export_records_delete_owned
  on public.export_records
  for delete
  using (public.edxso_owns_run(discovery_run_id));
