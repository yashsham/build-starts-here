/**
 * Provenance is kept separate from professional facts and AI assessments.
 * Every imported or retrieved record must be able to answer:
 * where did this come from, when was it retrieved, and how was it parsed?
 */
export type SourceKind = "demo" | "upload" | "manual_urls" | "licensed_provider";

export type ExtractionStatus = "pending" | "partial" | "complete" | "failed";

export interface SourceProvenance {
  sourceId: string;
  sourceKind: SourceKind;
  providerId: string | null;
  retrievedAt: string;
  extractionMethod: string;
  evidenceRefs: string[];
}
