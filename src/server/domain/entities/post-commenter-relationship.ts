import type { ExtractionStatus, SourceProvenance } from "../value-objects/provenance";

export interface RelationshipEvidence {
  commentId: string | null;
  excerpt: string | null;
  commentedAt: string | null;
  sourceUrl: string | null;
}

/**
 * The join entity that must survive every profile deduplication.
 * Uniqueness is (postId, commenterId); repeated comments on the same post are
 * aggregated into commentCount/evidence rather than creating duplicate links.
 */
export interface PostCommenterRelationship {
  runId: string;
  postId: string;
  commenterId: string;
  commentCount: number;
  firstCommentAt: string | null;
  lastCommentAt: string | null;
  extractionStatus: ExtractionStatus;
  evidence: RelationshipEvidence[];
  provenance: SourceProvenance;
  createdAt: string;
}
