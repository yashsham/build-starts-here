/**
 * Semantic Embedding & Similarity Engine — Prompt 10.
 *
 * Value objects for semantic document construction, target category
 * registration, embedding generation, cosine similarity, and hybrid
 * evaluation results.
 *
 * Compliance: never fabricate embeddings, never treat similarity as verified
 * professional evidence, keep similarity separate from final ranking,
 * preserve source provenance, never assume an embedding API exists.
 */

import type { ProfileAssessment, AnalysisEvidence } from "../entities/profile-analysis";
import type { SchoolEcosystemIndicator } from "./ai-analysis";

export type { SchoolEcosystemIndicator };
export type EmbeddingProviderId = "nvidia" | "none";

/** Embedding lifecycle statuses. */
export type EmbeddingStatus =
  | "pending"
  | "running"
  | "completed"
  | "partial"
  | "failed"
  | "skipped";

/** A semantic document built from a profile for embedding. */
export interface SemanticDocument {
  commenterId: string;
  content: string;
  fields: SemanticField[];
  metadata: SemanticMetadata;
  inputHash: string;
}

/** A field extracted into a semantic document. */
export interface SemanticField {
  name: string;
  value: string;
  source: "source_provided" | "provider_enriched" | "user_supplied";
  sourceReference: string;
}

/** Metadata about a semantic document. */
export interface SemanticMetadata {
  modelId: string;
  dimensions: number;
  provider: EmbeddingProviderId;
  version: string;
  createdAt: string;
}

/** Embedding result for a single document. */
export interface EmbeddingResult {
  commenterId: string;
  vector: number[];
  dimensions: number;
  modelId: string;
  provider: EmbeddingProviderId;
  inputHash: string;
  latencyMs: number;
  tokensUsed: number | null;
  error: { code: string; message: string } | null;
}

/** A registered target professional category. */
export interface TargetCategory {
  id: SchoolEcosystemIndicator | "custom";
  label: string;
  description: string;
  semanticDocument: string;
  keywords: string[];
}

/** Similarity between a profile and a target category. */
export interface CategorySimilarity {
  categoryId: string;
  categoryLabel: string;
  similarity: number; // 0.0 - 1.0 cosine similarity
  evidence: string[];
  source: "embedding" | "llm" | "hybrid";
}

/** Result of computing similarities for one profile against all categories. */
export interface ProfileSimilarityResult {
  commenterId: string;
  categorySimilarities: CategorySimilarity[];
  maxSimilarity: number;
  bestMatchCategory: string | null;
  embeddingError: { code: string; message: string } | null;
  warnings: string[];
}

/** Aggregated result of semantic evaluation across a discovery run. */
export interface AggregatedSemanticResult {
  runId: string;
  workspaceId: string;
  sourceId: string;
  status: EmbeddingStatus;
  startedAt: string;
  completedAt: string;
  totalProfiles: number;
  profilesEmbedded: number;
  profilesSkipped: number;
  profilesFailed: number;
  embeddingProvider: EmbeddingProviderId;
  embeddingModel: string;
  embeddingDimensions: number;
  providerLimitReached: boolean;
  cacheHits: number;
  perProfile: ProfileSimilarityResult[];
  warnings: string[];
  error: { code: string; message: string } | null;
}

/** Cached embedding entry keyed by input hash. */
export interface CachedEmbedding {
  inputHash: string;
  commenterId: string;
  vector: number[];
  modelId: string;
  dimensions: number;
  provider: EmbeddingProviderId;
  createdAt: string;
}

/** Configuration for the semantic service. */
export interface SemanticServiceConfig {
  embedding: {
    enabled: boolean;
    providerId: EmbeddingProviderId;
    modelId: string | null;
    baseUrl: string | null;
    dimensions: number | null;
    apiKey: string | null;
  };
  maxConcurrency: number;
  timeoutMs: number;
  maxRetries: number;
  cacheEnabled: boolean;
  semanticVersion: string;
}
