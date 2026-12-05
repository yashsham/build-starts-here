-- ============================================================================
-- EDXSO School Influencer Intelligence — PostgREST role grants
--
-- WHY THIS FILE EXISTS
-- The Supabase project has all nine application tables, but the `anon` and
-- `authenticated` roles have no privileges on them. Every read and write from
-- the API therefore fails with:
--
--   401  {"code":"42501","message":"permission denied for table discovery_runs"}
--
-- The schema, RLS policies and seed data are managed by Lovable (see AGENTS.md),
-- so this file is NOT a migration. Run it once from the Supabase SQL editor
-- (Dashboard -> SQL Editor -> New query -> Run), or paste it to Lovable.
--
-- It only grants table privileges. It does not change the schema, the RLS
-- policies, or any data.
-- ============================================================================

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on table public.data_sources to anon, authenticated, service_role;
grant select, insert, update, delete on table public.discovery_runs to anon, authenticated, service_role;
grant select, insert, update, delete on table public.discovered_posts to anon, authenticated, service_role;
grant select, insert, update, delete on table public.commenter_profiles to anon, authenticated, service_role;
grant select, insert, update, delete on table public.post_commenter_relationships to anon, authenticated, service_role;
grant select, insert, update, delete on table public.profile_analyses to anon, authenticated, service_role;
grant select, insert, update, delete on table public.relevance_scores to anon, authenticated, service_role;
grant select, insert, update, delete on table public.export_records to anon, authenticated, service_role;
grant select, insert, update, delete on table public.profile_embeddings to anon, authenticated, service_role;
grant select, insert, update, delete on table public.target_category_embeddings to anon, authenticated, service_role;
grant select, insert, update, delete on table public.workspace_sources to anon, authenticated, service_role;

-- Sequence access for tables that use generated ids.
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- The API uses the service-role key for its own writes (it bypasses RLS), so
-- once SUPABASE_SERVICE_ROLE_KEY is set the grants above are only needed for
-- direct browser access to the tables.
