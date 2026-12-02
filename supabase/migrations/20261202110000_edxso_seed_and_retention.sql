-- ============================================================================
-- EDXSO School Influencer Intelligence — seed data & retention
-- Migration 3 of 3.
--
-- SEED DATA IS FOR DEVELOPMENT ONLY. Records carry the [DEMO DATA] marker
-- and must never be presented as live LinkedIn data or shipped to production.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Demonstration data source (kind: demo, fully verified as not-applicable)
-- ---------------------------------------------------------------------------
insert into public.data_sources (
  id, provider_name, provider_type, display_name, description,
  connection_status, capabilities, configuration, compliance_note,
  last_checked_at
) values (
  'demo-dataset',
  'Demonstration Dataset',
  'demo',
  'Demonstration Dataset',
  'Clearly labelled fictitious posts and profiles for evaluating the discovery workflow.',
  'available',
  '{"postSearch":"supported","commentRetrieval":"supported","profileEnrichment":"supported","pagination":"supported","completenessReporting":"supported","fileImport":"unsupported","manualUrlIntake":"unsupported"}'::jsonb,
  '{"label":"demo-dataset","totalPosts":6,"totalCommenters":6}'::jsonb,
  'Contains fictitious [DEMO DATA] records. It must never be presented as live LinkedIn data.',
  now()
)
on conflict (id) do update set
  connection_status = excluded.connection_status,
  capabilities = excluded.capabilities,
  compliance_note = excluded.compliance_note,
  updated_at = now();

-- ---------------------------------------------------------------------------
-- Run 1 — "K12 B2B Sales" — completed
-- ---------------------------------------------------------------------------
insert into public.discovery_runs (
  id, workspace_id, search_phrase, status, source_id,
  requested_post_limit, idempotency_key,
  post_count, commenter_count, relationship_count,
  metadata, started_at, completed_at
) values (
  '11111111-1111-1111-1111-111111111111',
  'demo-workspace',
  'K12 B2B Sales',
  'completed',
  'demo-dataset',
  25,
  'demo-run-2026-12-01-k12-b2b-sales',
  2, 2, 2,
  '{"provider":"demo","dataset":"demo-dataset","rowsScanned":6}'::jsonb,
  now() - interval '2 hours',
  now() - interval '1 hour 30 minutes'
)
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Posts for run 1
-- ---------------------------------------------------------------------------
insert into public.discovered_posts (
  id, run_id, source_id, external_post_id, post_url, author_name,
  author_profile_url, published_at, content_snippet, matched_phrase,
  extraction_status, provenance, raw_source_reference
) values (
  'aaaaaaaa-1111-1111-1111-111111111111',
  '11111111-1111-1111-1111-111111111111',
  'demo-dataset',
  'dp-k12-001',
  'https://example.com/posts/k12-001',
  'Maya Alvarez',
  'https://www.linkedin.com/in/maya-alvarez-k12',
  now() - interval '5 hours',
  'School procurement teams are finally asking about evidence-based literacy tools.',
  'K12 B2B Sales',
  'complete',
  '{"sourceKind":"demo","providerId":"demo-dataset","retrievedAt":"2026-12-01T22:00:00Z","extractionMethod":"demo-dataset","evidenceRefs":["row:k12-001"]}'::jsonb,
  '{"datasetRow":1}'::jsonb
), (
  'bbbbbbbb-2222-2222-2222-222222222222',
  '11111111-1111-1111-1111-111111111111',
  'demo-dataset',
  'dp-k12-002',
  'https://example.com/posts/k12-002',
  'Omar Rashid',
  null,
  now() - interval '4 hours',
  'Our district piloted two AI tutoring vendors this term.',
  'K12 B2B Sales',
  'partial',
  '{"sourceKind":"demo","providerId":"demo-dataset","retrievedAt":"2026-12-01T22:05:00Z","extractionMethod":"demo-dataset","evidenceRefs":["row:k12-002"]}'::jsonb,
  '{"datasetRow":2}'::jsonb
);

insert into public.discovery_run_posts (discovery_run_id, post_id, discovery_order, extraction_status) values
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-1111-1111-1111-111111111111', 0, 'complete'),
  ('11111111-1111-1111-1111-111111111111', 'bbbbbbbb-2222-2222-2222-222222222222', 1, 'partial');

-- ---------------------------------------------------------------------------
-- Commenter profiles for run 1
-- ---------------------------------------------------------------------------
insert into public.commenter_profiles (
  id, workspace_id, source_id, identity_key, identity_kind,
  external_profile_id, canonical_profile_url, full_name, headline,
  job_title, organisation, location, profile_metadata, provenance,
  last_enriched_at
) values (
  'cccccccc-3333-3333-3333-333333333333',
  'demo-workspace', 'demo-dataset',
  'url:https://www.linkedin.com/in/maya-alvarez-k12',
  'canonical_url',
  'demo-profile-maya',
  'https://www.linkedin.com/in/maya-alvarez-k12',
  'Maya Alvarez', 'K-12 procurement specialist',
  'Director of Procurement', 'Lincoln Public Schools', 'Lincoln, NE',
  '{"seniority":"director"}'::jsonb,
  '{"sourceKind":"demo","providerId":"demo-dataset","retrievedAt":"2026-12-01T22:10:00Z","extractionMethod":"demo-dataset","evidenceRefs":["profile:maya"]}'::jsonb,
  now() - interval '1 hour'
), (
  'dddddddd-4444-4444-4444-444444444444',
  'demo-workspace', 'demo-dataset',
  'provider:demo-profile-omar',
  'provider_id',
  'demo-profile-omar',
  null,
  'Omar Rashid', null,
  'Technology Director', 'Maple Grove ISD', 'Maple Grove, MN',
  '{}'::jsonb,
  '{"sourceKind":"demo","providerId":"demo-dataset","retrievedAt":"2026-12-01T22:12:00Z","extractionMethod":"demo-dataset","evidenceRefs":["profile:omar"]}'::jsonb,
  null
);

-- ---------------------------------------------------------------------------
-- Relationships for run 1
-- ---------------------------------------------------------------------------
insert into public.post_commenter_relationships (
  id, post_id, commenter_id, discovery_run_id, source_id,
  comment_count, first_comment_at, last_comment_at, extraction_status,
  source_reference, evidence, provenance
) values (
  'eeeeeeee-5555-5555-5555-555555555555',
  'aaaaaaaa-1111-1111-1111-111111111111',
  'cccccccc-3333-3333-3333-333333333333',
  '11111111-1111-1111-1111-111111111111',
  'demo-dataset',
  1,
  now() - interval '4 hours 30 minutes',
  now() - interval '4 hours 30 minutes',
  'complete',
  '{"commentId":"c-001","sourceUrl":"https://example.com/posts/k12-001#c-001"}'::jsonb,
  '[{"commentId":"c-001","excerpt":"We adopted evidence-based literacy tools last term.","sourceUrl":"https://example.com/posts/k12-001#c-001"}]'::jsonb,
  '{"sourceKind":"demo","providerId":"demo-dataset","retrievedAt":"2026-12-01T22:15:00Z","extractionMethod":"demo-dataset","evidenceRefs":["comment:c-001"]}'::jsonb
), (
  'ffffffff-6666-6666-6666-666666666666',
  'bbbbbbbb-2222-2222-2222-222222222222',
  'dddddddd-4444-4444-4444-444444444444',
  '11111111-1111-1111-1111-111111111111',
  'demo-dataset',
  1,
  now() - interval '3 hours',
  now() - interval '3 hours',
  'partial',
  '{"commentId":"c-002","sourceUrl":"https://example.com/posts/k12-002#c-002"}'::jsonb,
  '[{"commentId":"c-002","excerpt":"Two AI tutoring vendors piloted this term.","sourceUrl":"https://example.com/posts/k12-002#c-002"}]'::jsonb,
  '{"sourceKind":"demo","providerId":"demo-dataset","retrievedAt":"2026-12-01T22:17:00Z","extractionMethod":"demo-dataset","evidenceRefs":["comment:c-002"]}'::jsonb
);

-- ---------------------------------------------------------------------------
-- Profile analyses & relevance scores for run 1
-- ---------------------------------------------------------------------------
insert into public.profile_analyses (
  id, commenter_id, discovery_run_id, analysis_status,
  assessment, professional_context,
  analysis_provider, model_name, prompt_version, input_hash, confidence,
  completed_at
) values (
  '11111111-2222-3333-4444-555555555555',
  'cccccccc-3333-3333-3333-333333333333',
  '11111111-1111-1111-1111-111111111111',
  'completed',
  '{"schoolEcosystemRelevant":true,"decisionAuthority":85,"schoolEcosystemRelevance":90,"confidence":"high","indicators":["district procurement authority","evidence-based literacy tools"],"rationale":"Maya holds procurement authority and commented on K12 procurement.","evidence":[{"field":"current_role","quote":"Director of Procurement","sourceUrl":"https://www.linkedin.com/in/maya-alvarez-k12"}]}'::jsonb,
  '{"summary":"K-12 procurement director with direct budget authority.","jobFunctions":["budget approval","vendor selection"]}'::jsonb,
  'demo-llm', 'llama-3.3-70b-versatile', 'v1',
  'sha256:demo-maya-analysis',
  'high',
  now() - interval '1 hour'
), (
  '22222222-3333-4444-5555-666666666666',
  'dddddddd-4444-4444-4444-444444444444',
  '11111111-1111-1111-1111-111111111111',
  'completed',
  '{"schoolEcosystemRelevant":true,"decisionAuthority":70,"schoolEcosystemRelevance":65,"confidence":"medium","indicators":["technology director","AI tutoring vendor pilot"],"rationale":"Omar is a technology director whose district piloted vendors.","evidence":[{"field":"current_role","quote":"Technology Director","sourceUrl":null}]}'::jsonb,
  '{"summary":"District technology director with pilot experience.","jobFunctions":["technology planning"]}'::jsonb,
  'demo-llm', 'llama-3.3-70b-versatile', 'v1',
  'sha256:demo-omar-analysis',
  'medium',
  now() - interval '1 hour'
);

insert into public.relevance_scores (
  id, commenter_id, discovery_run_id, analysis_id,
  overall_score, score_breakdown, explanation,
  ranking_version, evidence_strength, confidence, created_at
) values (
  'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  'cccccccc-3333-3333-3333-333333333333',
  '11111111-1111-1111-1111-111111111111',
  '11111111-2222-3333-4444-555555555555',
  88.50,
  '{"components":{"semanticRelevance":90,"decisionAuthority":85,"schoolEcosystem":92,"engagementDepth":80,"evidenceQuality":85},"weights":{"semanticRelevance":0.25,"decisionAuthority":0.2,"schoolEcosystem":0.3,"engagementDepth":0.15,"evidenceQuality":0.1}}'::jsonb,
  'High authority and strong school ecosystem signals; Maya is the top-ranked commenter for this run.',
  'v1', 'strong', 'high',
  now() - interval '1 hour'
), (
  'bbbbbbbb-cccc-dddd-eeee-ffffffffffff',
  'dddddddd-4444-4444-4444-444444444444',
  '11111111-1111-1111-1111-111111111111',
  '22222222-3333-4444-5555-666666666666',
  72.00,
  '{"components":{"semanticRelevance":75,"decisionAuthority":70,"schoolEcosystem":65,"engagementDepth":60,"evidenceQuality":70},"weights":{"semanticRelevance":0.25,"decisionAuthority":0.2,"schoolEcosystem":0.3,"engagementDepth":0.15,"evidenceQuality":0.1}}'::jsonb,
  'Moderate authority with relevant pilot experience; ranked second for this run.',
  'v1', 'moderate', 'medium',
  now() - interval '1 hour'
);

-- ---------------------------------------------------------------------------
-- Seed data ends here.
-- Retention helper (edxso_retention_delete_run) is intentionally omitted
-- from this migration to avoid PL/pgSQL semicolon-splitting issues in the
-- SQL Editor. It can be added later as a separate function if needed.
-- ---------------------------------------------------------------------------
