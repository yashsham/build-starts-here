import type { ExtractionStatus, SourceProvenance } from "./provenance";

/**
 * Result of a post discovery operation.
 * Contains the posts found and the extraction state for each.
 */
export interface DiscoveryResult {
  posts: DiscoveredPostResult[];
  totalRequested: number;
  totalReturned: number;
  completeness: "complete" | "partial" | "unknown";
  warnings: string[];
}

export interface DiscoveredPostResult {
  post: {
    providerPostId: string | null;
    url: string | null;
    authorName: string | null;
    authorProfileUrl: string | null;
    publishedAt: string | null;
    snippet: string | null;
    matchedPhrase: string;
  };
  extractionStatus: ExtractionStatus;
  commenters?: CommenterResult[];
  commenterExtractionStatus?: ExtractionStatus;
  sourceReference: Record<string, unknown>;
}

/**
 * Result of a commenter extraction operation for a single post.
 */
export interface CommenterResult {
  commenter: {
    providerProfileId: string | null;
    profileUrl: string | null;
    name: string | null;
    headline: string | null;
    currentRole: string | null;
    organisation: string | null;
    location: string | null;
    commentId: string | null;
    commentedAt: string | null;
    excerpt: string | null;
  };
  extractionStatus: ExtractionStatus;
}

/**
 * Outcome of persisting a discovery run's data.
 */
export interface PersistenceOutcome {
  runId: string;
  postsInserted: number;
  postsSkipped: number;
  commentersInserted: number;
  commentersSkipped: number;
  relationshipsInserted: number;
  relationshipsSkipped: number;
  analysesInserted: number;
  scoresInserted: number;
  warnings: string[];
}

/**
 * Configuration for a single acquisition source.
 */
export interface AcquisitionSourceConfig {
  kind: "demo" | "upload" | "manual_urls" | "licensed_provider";
  sourceId: string;
  providerId: string | null;
  enabled: boolean;
}

/**
 * Normalised URL result.
 */
export interface NormalisedUrl {
  url: string | null;
  isLinkedIn: boolean;
  isPostUrl: boolean;
  isProfileUrl: boolean;
  error: string | null;
}

/**
 * Import validation result for CSV/JSON files.
 */
export interface ImportValidationResult {
  accepted: number;
  rejected: number;
  duplicated: number;
  errors: ImportError[];
  dataset: ReturnType<typeof import("@/lib/discovery-model").parseDatasetFile> | null;
}

export interface ImportError {
  row: number;
  field: string;
  message: string;
  value: unknown;
}
