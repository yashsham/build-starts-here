import type { ExtractionStatus, SourceProvenance } from "./provenance";
import type { ProfileIdentity } from "./identity";

/**
 * Commenter Extraction Engine — Prompt 07.
 *
 * Value objects for tracking commenter extraction progress, results, and
 * completeness. Extraction is intentionally provider-agnostic: all
 * provider-specific operations live in the provider adapters; this module
 * only orchestrates, normalises, deduplicates, and persists.
 */

/** Extraction lifecycle statuses. */
export type CommenterExtractionStatus = "pending" | "running" | "completed" | "partial" | "failed";

/** Per-post pagination and completeness telemetry. */
export interface CommenterPaginationProgress {
  pagesRequested: number;
  pagesProcessed: number;
  commentersRetrieved: number;
  uniqueProfilesIdentified: number;
  duplicateRecordsEncountered: number;
  failedPages: number;
  hasMorePages: boolean;
  providerLimitReached: boolean;
  startTime: string;
  endTime: string | null;
}

/** A single comment occurrence on a post. */
export interface CommenterOccurrence {
  postId: string;
  commentId: string | null;
  commentedAt: string | null;
  excerpt: string | null;
}

/**
 * Normalised commenter fields resolved to a single identity.
 * Missing values are preserved as null; nothing is inferred.
 */
export interface ResolvedCommenter {
  identity: ProfileIdentity;
  profileUrl: string | null;
  providerProfileId: string | null;
  name: string | null;
  headline: string | null;
  currentRole: string | null;
  organization: string | null;
  location: string | null;
  commentId: string | null;
  commentedAt: string | null;
  excerpt: string | null;
}

/** Result of extracting commenters for a single post. */
export interface PostCommenterExtractionResult {
  postId: string;
  providerPostId: string | null;
  commenters: ResolvedCommenter[];
  occurrences: Array<ResolvedCommenter & { postId: string }>;
  pagination: CommenterPaginationProgress;
  extractionStatus: ExtractionStatus;
  completeness: "complete" | "partial" | "failed" | "unknown";
  warnings: string[];
}

/** Aggregated result of extracting commenters across every post in a run. */
export interface AggregatedCommenterExtractionResult {
  runId: string;
  sourceId: string;
  workspaceId: string;
  status: CommenterExtractionStatus;
  startedAt: string;
  completedAt: string;
  totalPosts: number;
  postsProcessed: number;
  postsFailed: number;
  totalCommenterOccurrences: number;
  uniqueCommenters: number;
  duplicateRecordsEncountered: number;
  profilesUpserted: number;
  profilesSkipped: number;
  relationshipsCreated: number;
  relationshipsSkipped: number;
  pagesRequested: number;
  pagesProcessed: number;
  failedPages: number;
  providerLimitReached: boolean;
  completeness: "complete" | "partial" | "failed";
  perPost: PostCommenterExtractionResult[];
  warnings: string[];
  error: { code: string; message: string } | null;
}

/**
 * Lightweight summary exposed through the discovery status and commenters
 * endpoints.
 */
export interface CommenterExtractionSummary {
  status: CommenterExtractionStatus;
  startedAt: string | null;
  completedAt: string | null;
  uniqueCommenters: number;
  relationships: number;
  pagesProcessed: number;
  providerLimitReached: boolean;
  warnings: string[];
}
