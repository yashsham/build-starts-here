/**
 * Export Engine — Prompt 12.
 *
 * Value objects for CSV/JSON export of discovery results with full
 * post-commenter relationship traceability.
 *
 * Compliance: never export fabricated records, never lose relationships,
 * never expose private exports publicly, always validate referential
 * integrity, never silently omit records.
 */

import type { CommenterProfile } from "../entities/commenter-profile";
import type { DiscoveredPost } from "../entities/discovered-post";
import type { PostCommenterRelationship } from "../entities/post-commenter-relationship";
import type { ProfileAnalysis } from "../entities/profile-analysis";
import type { RelevanceScore } from "../entities/relevance-score";
import type { DiscoveryRun } from "../entities/discovery-run";
import type { SourceProvenance } from "./provenance";

/** Export format. */
export type ExportFormat = "csv" | "json";

/** Export scope. */
export type ExportScope = "all" | "selected";

/** Export lifecycle statuses. */
export type ExportStatus = "queued" | "processing" | "completed" | "failed";

/** Scope of data included in an export. */
export interface ExportScopeConfig {
  scope: ExportScope;
  profileIds?: string[] | null | undefined; // Required when scope is "selected"
  includePosts: boolean;
  includeRelationships: boolean;
  includeAnalysis: boolean;
  includeRankings: boolean;
}

/** Export request validation result. */
export interface ExportRequest {
  runId: string;
  format: ExportFormat;
  scopeConfig: ExportScopeConfig;
  requestedBy: string | null;
}

/** Record of an export request. */
export interface ExportRecord {
  id: string;
  discoveryRunId: string;
  exportFormat: ExportFormat;
  exportStatus: ExportStatus;
  requestedBy: string | null;
  requestedAt: string;
  completedAt: string | null;
  metadata: Record<string, unknown>;
  errorSummary: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

/** A row in the posts.csv export. */
export interface ExportPostRow {
  postId: string;
  runId: string;
  providerPostId: string | null;
  postUrl: string | null;
  authorName: string | null;
  authorProfileUrl: string | null;
  publishedAt: string | null;
  contentSnippet: string | null;
  matchedPhrase: string;
  extractionStatus: string;
  sourceId: string;
}

/** A row in the commenters.csv export. */
export interface ExportCommenterRow {
  commenterId: string;
  runId: string;
  identityKey: string;
  identityKind: string;
  canonicalProfileUrl: string | null;
  displayName: string | null;
  headline: string | null;
  currentRole: string | null;
  organization: string | null;
  location: string | null;
  providerProfileId: string | null;
  completenessPercentage: number | null;
  enrichmentStatus: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
}

/** A row in the post_commenter_relationships.csv export. */
export interface ExportRelationshipRow {
  relationshipId: string;
  postId: string;
  commenterId: string;
  runId: string;
  postUrl: string | null;
  profileUrl: string | null;
  commentCount: number;
  firstCommentAt: string | null;
  lastCommentAt: string | null;
  extractionStatus: string;
  sourceReference: string;
}

/** A row in the profile_analysis.csv export. */
export interface ExportAnalysisRow {
  analysisId: string;
  commenterId: string;
  runId: string;
  analysisStatus: string;
  schoolEcosystemRelevant: boolean | null;
  decisionAuthority: number | null;
  schoolEcosystemRelevance: number | null;
  confidence: string | null;
  indicators: string[];
  rationale: string | null;
  evidenceCount: number;
  modelProvider: string | null;
  modelId: string | null;
  rankingVersion: string | null;
  computedAt: string | null;
}

/** A row in the rankings.csv export. */
export interface ExportRankingRow {
  rank: number;
  commenterId: string;
  overallScore: number;
  relevanceCategory: string;
  confidence: string | null;
  schoolEcosystemScore: number | null;
  decisionMakerScore: number | null;
  k12B2BProfessionalScore: number | null;
  multiSchoolScore: number | null;
  evidenceStrengthScore: number | null;
  explanation: string | null;
  rankingVersion: string;
}

/** Complete export package. */
export interface ExportPackage {
  exportId: string;
  format: ExportFormat;
  runId: string;
  scopeConfig: ExportScopeConfig;
  posts: ExportPostRow[];
  commenters: ExportCommenterRow[];
  relationships: ExportRelationshipRow[];
  analyses: ExportAnalysisRow[];
  rankings: ExportRankingRow[];
  metadata: {
    generatedAt: string;
    source: string;
    recordCounts: {
      posts: number;
      commenters: number;
      relationships: number;
      analyses: number;
      rankings: number;
    };
    partialExtractionWarning: string | null;
  };
}

/** CSV column definitions for stable ordering. */
export const CSV_COLUMNS: Record<string, string[]> = {
  posts: [
    "postId",
    "runId",
    "providerPostId",
    "postUrl",
    "authorName",
    "authorProfileUrl",
    "publishedAt",
    "contentSnippet",
    "matchedPhrase",
    "extractionStatus",
    "sourceId",
  ],
  commenters: [
    "commenterId",
    "runId",
    "identityKey",
    "identityKind",
    "canonicalProfileUrl",
    "displayName",
    "headline",
    "currentRole",
    "organization",
    "location",
    "providerProfileId",
    "completenessPercentage",
    "enrichmentStatus",
    "firstSeenAt",
    "lastSeenAt",
  ],
  relationships: [
    "relationshipId",
    "postId",
    "commenterId",
    "runId",
    "postUrl",
    "profileUrl",
    "commentCount",
    "firstCommentAt",
    "lastCommentAt",
    "extractionStatus",
    "sourceReference",
  ],
  analyses: [
    "analysisId",
    "commenterId",
    "runId",
    "analysisStatus",
    "schoolEcosystemRelevant",
    "decisionAuthority",
    "schoolEcosystemRelevance",
    "confidence",
    "indicators",
    "rationale",
    "evidenceCount",
    "modelProvider",
    "modelId",
    "rankingVersion",
    "computedAt",
  ],
  rankings: [
    "rank",
    "commenterId",
    "overallScore",
    "relevanceCategory",
    "confidence",
    "schoolEcosystemScore",
    "decisionMakerScore",
    "k12B2BProfessionalScore",
    "multiSchoolScore",
    "evidenceStrengthScore",
    "explanation",
    "rankingVersion",
  ],
};

/** JSON export schema version. */
export const JSON_SCHEMA_VERSION = "1.0";

/** Safe filename characters. */
export const SAFE_FILENAME_CHARS = /[^a-zA-Z0-9._-]/g;

/** Maximum filename length. */
export const MAX_FILENAME_LENGTH = 200;

/**
 * Sanitise a string for safe CSV output. Prevents formula injection by
 * prefixing values that start with =, +, -, @, or tab with a tab character.
 * Escapes quotes and wraps in quotes if the value contains commas, quotes,
 * or newlines.
 */
export function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) return "";

  const str = String(value);

  // Formula injection protection: prefix dangerous leading chars with tab
  if (/^[=+\-@\t]/.test(str)) {
    return `"\t${str.replace(/"/g, '""')}"`;
  }

  // If contains comma, quote, or newline, wrap in quotes and escape internal quotes
  if (/[,"\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }

  return str;
}

/**
 * Sanitise a filename to prevent path traversal and unsafe characters.
 */
export function sanitizeFilename(filename: string): string {
  const sanitised = filename.replace(SAFE_FILENAME_CHARS, "_");
  return sanitised.slice(0, MAX_FILENAME_LENGTH);
}

/**
 * Format a date to ISO string or return empty string for null.
 */
export function formatDate(value: string | null | undefined): string {
  if (!value) return "";
  return value;
}

/**
 * Convert an array of rows to CSV string with headers.
 */
export function rowsToCsv<T extends Record<string, unknown>>(
  columns: string[],
  rows: T[],
): string {
  const header = columns.map((c) => escapeCsvValue(c)).join(",");
  const body = rows
    .map((row) =>
      columns
        .map((c) => escapeCsvValue(row[c]))
        .join(","),
    )
    .join("\n");

  return body.length > 0 ? `${header}\n${body}` : `${header}\n`;
}

/**
 * Build a JSON export package from export data.
 */
export function buildJsonExport(
  exportId: string,
  run: DiscoveryRun,
  scopeConfig: ExportScopeConfig,
  packageData: ExportPackage,
): Record<string, unknown> {
  return {
    schema_version: JSON_SCHEMA_VERSION,
    discovery_run: {
      id: run.id,
      workspace_id: run.workspaceId,
      phrase: run.phrase,
      source_id: run.sourceId,
      status: run.status,
      created_at: run.createdAt,
      started_at: run.startedAt,
      completed_at: run.completedAt,
      counts: run.counts,
    },
    scope: scopeConfig,
    posts: packageData.posts,
    commenters: packageData.commenters,
    relationships: packageData.relationships,
    profile_analyses: packageData.analyses,
    rankings: packageData.rankings,
    metadata: {
      generated_at: packageData.metadata.generatedAt,
      source: packageData.metadata.source,
      record_counts: packageData.metadata.recordCounts,
      partial_extraction_warning: packageData.metadata.partialExtractionWarning,
    },
  };
}

/**
 * Validate referential integrity of export data.
 * Every relationship must reference an existing post and commenter.
 * Returns any integrity errors found.
 */
export function validateReferentialIntegrity(
  posts: ExportPostRow[],
  commenters: ExportCommenterRow[],
  relationships: ExportRelationshipRow[],
  analyses: ExportAnalysisRow[],
  rankings: ExportRankingRow[],
): string[] {
  const errors: string[] = [];

  const postIds = new Set(posts.map((p) => p.postId));
  const commenterIds = new Set(commenters.map((c) => c.commenterId));

  // Every relationship must reference an existing post and commenter
  for (const rel of relationships) {
    if (!postIds.has(rel.postId)) {
      errors.push(
        `Relationship ${rel.relationshipId} references non-existent post ${rel.postId}`,
      );
    }
    if (!commenterIds.has(rel.commenterId)) {
      errors.push(
        `Relationship ${rel.relationshipId} references non-existent commenter ${rel.commenterId}`,
      );
    }
  }

  // Every analysis must reference an existing commenter
  for (const analysis of analyses) {
    if (!commenterIds.has(analysis.commenterId)) {
      errors.push(
        `Analysis ${analysis.analysisId} references non-existent commenter ${analysis.commenterId}`,
      );
    }
  }

  // Every ranking must reference an existing commenter
  for (const ranking of rankings) {
    if (!commenterIds.has(ranking.commenterId)) {
      errors.push(
        `Ranking for commenter ${ranking.commenterId} references non-existent commenter`,
      );
    }
  }

  return errors;
}