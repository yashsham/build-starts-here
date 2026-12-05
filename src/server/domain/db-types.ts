import type {
  CommenterProfile,
  DataSource,
  DataSourceCapabilities,
  DataSourceStatus,
  DataSourceVerification,
  DiscoveredPost,
  DiscoveryRun,
  DiscoveryRunCounts,
  DiscoveryRunError,
  DiscoveryRunStatus,
  ProfileAnalysis,
  ProfileAssessment,
  PostCommenterRelationship,
  RelationshipEvidence,
  RelevanceScore,
  ScoreComponents,
  ScoreWeights,
} from "../domain/entities";
import type { ProfileIdentityKind } from "../domain/value-objects/identity";
import type { SourceKind } from "../domain/value-objects/provenance";
import type { Paginated, PaginationParams } from "../domain/value-objects/pagination";

export type Json = unknown;

/**
 * PostgREST returns JSON columns already parsed, and timestamps as ISO strings.
 * These types mirror the SQL schema exactly so repositories stay typed.
 */
export interface DbDataSource {
  id: string;
  provider_name: string;
  provider_type: string;
  display_name: string;
  description: string;
  connection_status: string;
  capabilities: Json;
  configuration: Json;
  compliance_note: string;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbDiscoveryRun {
  id: string;
  workspace_id: string;
  user_id: string | null;
  search_phrase: string;
  status: string;
  source_id: string;
  requested_post_limit: number;
  idempotency_key: string | null;
  post_count: number;
  commenter_count: number;
  relationship_count: number;
  error_summary: Json | null;
  metadata: Json;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbDiscoveredPost {
  id: string;
  run_id: string;
  source_id: string;
  external_post_id: string | null;
  post_url: string | null;
  author_name: string | null;
  author_profile_url: string | null;
  published_at: string | null;
  content_snippet: string | null;
  matched_phrase: string;
  extraction_status: string;
  provenance: Json;
  raw_source_reference: Json;
  created_at: string;
  updated_at: string;
}

export interface DbCommenterProfile {
  id: string;
  workspace_id: string;
  source_id: string;
  identity_key: string;
  identity_kind: string;
  external_profile_id: string | null;
  canonical_profile_url: string | null;
  full_name: string | null;
  headline: string | null;
  job_title: string | null;
  organisation: string | null;
  location: string | null;
  profile_metadata: Json;
  provenance: Json;
  first_seen_at: string;
  last_seen_at: string;
  last_enriched_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbPostCommenterRelationship {
  id: string;
  post_id: string;
  commenter_id: string;
  discovery_run_id: string;
  source_id: string;
  comment_count: number;
  first_comment_at: string | null;
  last_comment_at: string | null;
  extraction_status: string;
  source_reference: Json;
  evidence: Json;
  provenance: Json;
  created_at: string;
  updated_at: string;
}

export interface DbProfileAnalysis {
  id: string;
  commenter_id: string;
  discovery_run_id: string;
  analysis_status: string;
  assessment: Json | null;
  professional_context: Json;
  school_ecosystem_indicators: Json;
  evidence: Json;
  analysis_provider: string | null;
  model_name: string | null;
  prompt_version: string | null;
  input_hash: string;
  confidence: string | null;
  error: Json | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface DbRelevanceScore {
  id: string;
  commenter_id: string;
  discovery_run_id: string;
  analysis_id: string | null;
  overall_score: number;
  score_breakdown: Json;
  explanation: string;
  ranking_version: string;
  evidence_strength: string;
  confidence: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbExportRecord {
  id: string;
  discovery_run_id: string;
  export_format: string;
  export_status: string;
  requested_by: string | null;
  requested_at: string;
  completed_at: string | null;
  metadata: Json;
  error_summary: Json | null;
  created_at: string;
  updated_at: string;
}

/* ------------------------------------------------------------------ */
/* Mappers: DB row -> domain entity                                   */
/* ------------------------------------------------------------------ */

export function toDataSource(row: DbDataSource): DataSource {
  return {
    id: row.id,
    kind: row.provider_type as SourceKind,
    displayName: row.display_name,
    description: row.description,
    status: row.connection_status as DataSourceStatus,
    capabilities: toCapabilities(row.capabilities),
    complianceNote: row.compliance_note,
    verification: toDataSourceVerification(row),
  };
}

function toCapabilities(value: Json): DataSourceCapabilities {
  const c = value as Record<string, string> | null;
  const required = {
    postSearch: "unsupported" as const,
    commentRetrieval: "unsupported" as const,
    profileEnrichment: "unsupported" as const,
    pagination: "unsupported" as const,
    completenessReporting: "unsupported" as const,
    fileImport: "unsupported" as const,
    manualUrlIntake: "unsupported" as const,
  };
  if (!c || typeof c !== "object") return required;
  return {
    postSearch: capability(c["postSearch"]),
    commentRetrieval: capability(c["commentRetrieval"]),
    profileEnrichment: capability(c["profileEnrichment"]),
    pagination: capability(c["pagination"]),
    completenessReporting: capability(c["completenessReporting"]),
    fileImport: capability(c["fileImport"]),
    manualUrlIntake: capability(c["manualUrlIntake"]),
  };
}

function capability(value: unknown): "supported" | "unsupported" | "unknown" {
  if (value === "supported") return "supported";
  if (value === "unsupported") return "unsupported";
  return "unknown";
}

function toDataSourceVerification(row: DbDataSource): DataSourceVerification {
  return {
    configured: row.connection_status !== "not_configured",
    verification:
      row.connection_status === "configured_unverified"
        ? "unverified"
        : row.connection_status === "available"
          ? "verified"
          : "not_applicable",
    lastVerifiedAt: row.last_checked_at ?? null,
    providerId: null,
  };
}

export function toDiscoveryRun(row: DbDiscoveryRun): DiscoveryRun {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    userId: row.user_id ?? null,
    phrase: row.search_phrase,
    sourceId: row.source_id,
    status: row.status as DiscoveryRunStatus,
    requestedPostLimit: row.requested_post_limit,
    counts: {
      posts: row.post_count,
      commenters: row.commenter_count,
      relationships: row.relationship_count,
    },
    error: row.error_summary
      ? ({
          code: String((row.error_summary as Record<string, unknown>)["code"] ?? ""),
          message: String((row.error_summary as Record<string, unknown>)["message"] ?? ""),
        } as DiscoveryRunError)
      : null,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

export function toDiscoveredPost(row: DbDiscoveredPost): DiscoveredPost {
  return {
    id: row.id,
    runId: row.run_id,
    sourceId: row.source_id,
    providerPostId: row.external_post_id,
    canonicalUrl: row.post_url,
    authorName: row.author_name,
    authorProfileUrl: row.author_profile_url,
    publishedAt: row.published_at,
    snippet: row.content_snippet,
    matchedPhrase: row.matched_phrase,
    extractionStatus:
      row.extraction_status as import("../domain/value-objects/provenance").ExtractionStatus,
    provenance: row.provenance as import("../domain/value-objects/provenance").SourceProvenance,
    createdAt: row.created_at,
  };
}

export function toCommenterProfile(row: DbCommenterProfile): CommenterProfile {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    identityKey: row.identity_key,
    identityKind: row.identity_kind as ProfileIdentityKind,
    canonicalProfileUrl: row.canonical_profile_url,
    displayName: row.full_name,
    headline: row.headline,
    currentRole: row.job_title,
    organization: row.organisation,
    location: row.location,
    providerProfileId: row.external_profile_id,
    provenance: row.provenance as import("../domain/value-objects/provenance").SourceProvenance,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
  };
}

export function toRelationship(row: DbPostCommenterRelationship): PostCommenterRelationship {
  return {
    runId: row.discovery_run_id,
    postId: row.post_id,
    commenterId: row.commenter_id,
    commentCount: row.comment_count,
    firstCommentAt: row.first_comment_at,
    lastCommentAt: row.last_comment_at,
    extractionStatus:
      row.extraction_status as import("../domain/value-objects/provenance").ExtractionStatus,
    evidence: (row.evidence as RelationshipEvidence[]) ?? [],
    provenance: row.provenance as import("../domain/value-objects/provenance").SourceProvenance,
    createdAt: row.created_at,
  };
}

export function toProfileAnalysis(row: DbProfileAnalysis): ProfileAnalysis {
  return {
    id: row.id,
    runId: row.discovery_run_id,
    commenterId: row.commenter_id,
    status: row.analysis_status as import("../domain/entities/profile-analysis").AnalysisStatus,
    model:
      row.analysis_provider && row.model_name && row.prompt_version
        ? {
            provider: row.analysis_provider,
            modelId: row.model_name,
            promptVersion: row.prompt_version,
          }
        : null,
    inputHash: row.input_hash,
    assessment: (row.assessment as ProfileAssessment) ?? null,
    error: (row.error as { code: string; message: string } | null) ?? null,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

export function toRelevanceScore(row: DbRelevanceScore): RelevanceScore {
  const bd = row.score_breakdown as Record<string, unknown>;
  return {
    analysisId: row.analysis_id ?? "",
    runId: row.discovery_run_id,
    commenterId: row.commenter_id,
    total: row.overall_score,
    components: {
      semanticRelevance: numberOr(bd["semanticRelevance"]),
      decisionAuthority: numberOr(bd["decisionAuthority"]),
      schoolEcosystem: numberOr(bd["schoolEcosystem"]),
      engagementDepth: numberOr(bd["engagementDepth"]),
      evidenceQuality: numberOr(bd["evidenceQuality"]),
    } as ScoreComponents,
    weights: {
      semanticRelevance: numberOr(bd["semanticRelevance"]),
      decisionAuthority: numberOr(bd["decisionAuthority"]),
      schoolEcosystem: numberOr(bd["schoolEcosystem"]),
      engagementDepth: numberOr(bd["engagementDepth"]),
      evidenceQuality: numberOr(bd["evidenceQuality"]),
    } as ScoreWeights,
    rationale: row.explanation,
    confidence: row.confidence as import("../domain/entities/profile-analysis").AnalysisConfidence,
    computedAt: row.created_at,
  };
}

function numberOr(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

export function toExportRecord(row: DbExportRecord): DbExportRecord {
  return row;
}

/* ------------------------------------------------------------------ */
/* Mappers: domain entity -> DB insert/update row                     */
/* ------------------------------------------------------------------ */

export interface DbDiscoveryRunInsert {
  id?: string;
  workspace_id: string;
  user_id?: string | null;
  search_phrase: string;
  status?: string;
  source_id: string;
  requested_post_limit?: number;
  idempotency_key?: string | null;
  error_summary?: Json | null;
  metadata?: Json;
  started_at?: string | null;
  completed_at?: string | null;
}

export function discoveryRunToDb(run: DiscoveryRun): DbDiscoveryRunInsert {
  return {
    id: run.id,
    workspace_id: run.workspaceId,
    user_id: run.userId ?? null,
    search_phrase: run.phrase,
    status: run.status,
    source_id: run.sourceId,
    requested_post_limit: run.requestedPostLimit,
    error_summary: run.error ?? null,
    metadata: run.counts ? { counts: run.counts } : {},
  };
}

export interface DbCommenterProfileUpsert {
  id?: string;
  workspace_id: string;
  source_id: string;
  identity_key: string;
  identity_kind: string;
  external_profile_id?: string | null;
  canonical_profile_url?: string | null;
  full_name?: string | null;
  headline?: string | null;
  job_title?: string | null;
  organisation?: string | null;
  location?: string | null;
  profile_metadata?: Json;
  provenance?: Json;
  last_enriched_at?: string | null;
}

export function commenterProfileToDb(profile: CommenterProfile): DbCommenterProfileUpsert {
  return {
    id: profile.id,
    workspace_id: profile.workspaceId,
    source_id: profile.provenance.sourceId,
    identity_key: profile.identityKey,
    identity_kind: profile.identityKind,
    canonical_profile_url: profile.canonicalProfileUrl ?? null,
    full_name: profile.displayName ?? null,
    headline: profile.headline ?? null,
    job_title: profile.currentRole ?? null,
    organisation: profile.organization ?? null,
    location: profile.location ?? null,
    profile_metadata: {},
    provenance: profile.provenance,
  };
}

export interface DbDiscoveredPostInsert {
  id?: string;
  run_id: string;
  source_id: string;
  external_post_id?: string | null;
  post_url?: string | null;
  author_name?: string | null;
  author_profile_url?: string | null;
  published_at?: string | null;
  content_snippet?: string | null;
  matched_phrase: string;
  extraction_status?: string;
  provenance?: Json;
  raw_source_reference?: Json;
}

export function discoveredPostToDb(post: DiscoveredPost): DbDiscoveredPostInsert {
  return {
    id: post.id,
    run_id: post.runId,
    source_id: post.sourceId,
    external_post_id: post.providerPostId ?? null,
    post_url: post.canonicalUrl ?? null,
    author_name: post.authorName ?? null,
    author_profile_url: post.authorProfileUrl ?? null,
    published_at: post.publishedAt ?? null,
    content_snippet: post.snippet ?? null,
    matched_phrase: post.matchedPhrase,
    extraction_status: post.extractionStatus,
    provenance: post.provenance,
    raw_source_reference: {},
  };
}

export interface DbRelationshipInsert {
  id?: string;
  post_id: string;
  commenter_id: string;
  discovery_run_id: string;
  source_id: string;
  comment_count?: number;
  first_comment_at?: string | null;
  last_comment_at?: string | null;
  extraction_status?: string;
  source_reference?: Json;
  evidence?: Json;
  provenance?: Json;
}

export function relationshipToDb(rel: PostCommenterRelationship): DbRelationshipInsert {
  return {
    post_id: rel.postId,
    commenter_id: rel.commenterId,
    discovery_run_id: rel.runId,
    source_id: rel.provenance.sourceId,
    comment_count: rel.commentCount,
    first_comment_at: rel.firstCommentAt ?? null,
    last_comment_at: rel.lastCommentAt ?? null,
    extraction_status: rel.extractionStatus,
    source_reference: {},
    evidence: rel.evidence,
    provenance: rel.provenance,
  };
}

export interface DbProfileAnalysisInsert {
  id?: string;
  commenter_id: string;
  discovery_run_id: string;
  analysis_status?: string;
  assessment?: Json | null;
  professional_context?: Json;
  analysis_provider?: string | null;
  model_name?: string | null;
  prompt_version?: string | null;
  input_hash: string;
  confidence?: string | null;
  error?: Json | null;
}

export function profileAnalysisToDb(analysis: ProfileAnalysis): DbProfileAnalysisInsert {
  return {
    id: analysis.id,
    commenter_id: analysis.commenterId,
    discovery_run_id: analysis.runId,
    analysis_status: analysis.status,
    assessment: analysis.assessment ?? null,
    professional_context: {},
    input_hash: analysis.inputHash,
    confidence: analysis.model ? "medium" : null,
    error: analysis.error ?? null,
  };
}

export interface DbRelevanceScoreInsert {
  id?: string;
  commenter_id: string;
  discovery_run_id: string;
  analysis_id?: string | null;
  overall_score: number;
  score_breakdown: Json;
  explanation: string;
  ranking_version: string;
  evidence_strength?: string;
  confidence?: string | null;
}

export function relevanceScoreToDb(score: RelevanceScore): DbRelevanceScoreInsert {
  return {
    commenter_id: score.commenterId,
    discovery_run_id: score.runId,
    analysis_id: score.analysisId || null,
    overall_score: score.total,
    score_breakdown: {
      components: score.components,
      weights: score.weights,
    },
    explanation: score.rationale,
    ranking_version: "v1",
    confidence: score.confidence,
  };
}

export interface DbExportRecordInsert {
  discovery_run_id: string;
  export_format: string;
  export_status?: string;
  requested_by?: string | null;
  metadata?: Json;
}

/* ------------------------------------------------------------------ */
/* Pagination helpers                                                 */
/* ------------------------------------------------------------------ */

export interface PageResult<T> {
  items: T[];
  total: number;
}

export function parseContentRange(contentRange: string | null): number {
  if (!contentRange) return 0;
  const match = contentRange.match(/\d+$/);
  return match ? Number(match[0]) : 0;
}

export function rangeParams(params: PaginationParams): { offset: number; limit: number } {
  return { offset: params.offset, limit: params.limit };
}

export function toPaginated<T>(items: T[], total: number, params: PaginationParams): Paginated<T> {
  const consumed = params.offset + items.length;
  return {
    items,
    pagination: {
      limit: params.limit,
      offset: params.offset,
      total,
      hasMore: consumed < total,
      nextOffset: consumed < total ? consumed : null,
    },
  };
}
