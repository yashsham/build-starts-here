import type { ExtractionStatus, SourceProvenance } from "../value-objects/provenance";

/**
 * A post that matched a run's phrase. Posts are run-scoped: the same public
 * post discovered by two runs is represented twice so each run retains its own
 * retrieval evidence and completeness record.
 */
export interface DiscoveredPost {
  id: string;
  runId: string;
  sourceId: string;
  providerPostId: string | null;
  canonicalUrl: string | null;
  authorName: string | null;
  authorProfileUrl: string | null;
  publishedAt: string | null;
  snippet: string | null;
  matchedPhrase: string;
  extractionStatus: ExtractionStatus;
  provenance: SourceProvenance;
  createdAt: string;
}
