/**
 * Explainable Relevance Scoring & Ranking Engine — Prompt 11.
 *
 * Value objects for a configurable weighted scoring model that ranks
 * commenter profiles by their likely relevance to EDXSO's school-network
 * outreach. Keeps individual dimension scores separate from the final
 * relevance score so Prompt 12 (or UI) can implement transparent ranking
 * strategies.
 *
 * Compliance: no keyword-only scoring, no fabricated evidence, no
 * equating embedding similarity with verified expertise, no penalising
 * missing information as confirmed irrelevance, no mixing confidence
 * and relevance scores, preserve source traceability, keep scoring
 * configurable and reproducible.
 */

import type {
  ProfileAssessment,
  AnalysisEvidence,
  AnalysisConfidence,
} from "../entities/profile-analysis";
import type { CategorySimilarity, ProfileSimilarityResult } from "./semantic";
import type { SchoolEcosystemIndicator } from "./ai-analysis";

export type { AnalysisConfidence };

/** Relevance category thresholds. */
export type RelevanceCategory = "high" | "medium" | "low" | "insufficient_evidence";

/** All valid ranking relevance categories, in display order. */
export const RANKING_RELEVANCE_CATEGORIES: readonly RelevanceCategory[] = [
  "high",
  "medium",
  "low",
  "insufficient_evidence",
];

/** Type guard for the ranking relevance category union. */
export function isRankingRelevanceCategory(value: string): value is RelevanceCategory {
  return (RANKING_RELEVANCE_CATEGORIES as readonly string[]).includes(value);
}

/** Ranking lifecycle statuses. */
export type RankingStatus = "pending" | "running" | "completed" | "partial" | "failed";

/** Individual scoring dimension. */
export type ScoringDimension =
  | "school_ecosystem"
  | "decision_maker_relationships"
  | "k12_b2b_professional"
  | "multi_school_experience"
  | "evidence_strength";

/** Weight configuration for a single dimension. Must sum to 100 across all dimensions. */
export interface DimensionWeight {
  dimension: ScoringDimension;
  weight: number; // 0-100
}

/** Complete ranking configuration. Versioned for reproducibility. */
export interface RankingConfiguration {
  version: string;
  name: string;
  description: string;
  weights: Record<ScoringDimension, number>;
  categoryThresholds: Record<RelevanceCategory, number>; // min score for each category
}

/** Score for a single dimension with supporting evidence. */
export interface DimensionScore {
  dimension: ScoringDimension;
  score: number; // 0-100
  weight: number;
  weightedScore: number; // score * weight / 100
  evidence: string[];
  evidenceReferences: string[];
  missingEvidence: string[];
  confidence: AnalysisConfidence;
}

/** Strength assessment for supporting evidence. */
export interface EvidenceStrength {
  dimension: ScoringDimension;
  strength: "strong" | "moderate" | "weak" | "none";
  score: number; // 0-100
  rationale: string;
  supportingQuotes: string[];
  sourceReferences: string[];
}

/** Result of scoring a single profile. */
export interface ProfileRankingResult {
  commenterId: string;
  overallScore: number; // 0-100
  dimensionScores: DimensionScore[];
  evidenceStrength: EvidenceStrength[];
  relevanceCategory: RelevanceCategory;
  confidence: AnalysisConfidence;
  explanation: RankingExplanation;
  rankingVersion: string;
  computedAt: string;
  warnings: string[];
}

/** Components of a human-readable explanation. */
export interface RankingExplanation {
  summary: string;
  positiveEvidence: string[];
  missingEvidence: string[];
  conflictingEvidence: string[];
  methodology: string;
}

/** Aggregated result of ranking all profiles in a run. */
export interface AggregatedRankingResult {
  runId: string;
  workspaceId: string;
  sourceId: string;
  status: RankingStatus;
  startedAt: string;
  completedAt: string;
  totalProfiles: number;
  profilesRanked: number;
  profilesSkipped: number;
  profilesFailed: number;
  rankingConfiguration: RankingConfiguration;
  perProfile: ProfileRankingResult[];
  warnings: string[];
  error: { code: string; message: string } | null;
}

/** A ranked profile entry for API output (sorted by overallScore desc). */
export interface RankedProfileEntry {
  rank: number;
  commenterId: string;
  overallScore: number;
  relevanceCategory: RelevanceCategory;
  confidence: AnalysisConfidence;
  dimensionScores: Record<ScoringDimension, number>;
  evidenceStrength: Record<ScoringDimension, "strong" | "moderate" | "weak" | "none">;
  explanation: RankingExplanation;
  associatedPosts: Array<{
    postId: string;
    postUrl: string | null;
    commentedAt: string | null;
  }>;
}

/** Default ranking configuration (engineering recommendation, not assignment-mandated). */
export const DEFAULT_RANKING_CONFIGURATION: RankingConfiguration = {
  version: "v1",
  name: "default-school-ecosystem-ranking",
  description:
    "Weighted scoring model for EDXSO school-network outreach relevance. " +
    "Weights are initial engineering recommendations and are configurable.",
  weights: {
    school_ecosystem: 30,
    decision_maker_relationships: 25,
    k12_b2b_professional: 20,
    multi_school_experience: 15,
    evidence_strength: 10,
  },
  categoryThresholds: {
    high: 70,
    medium: 40,
    low: 15,
    insufficient_evidence: 0,
  },
};

/** Validate that weights sum to 100 and all dimensions are present. */
export function validateRankingConfiguration(config: RankingConfiguration): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  const dimensions: ScoringDimension[] = [
    "school_ecosystem",
    "decision_maker_relationships",
    "k12_b2b_professional",
    "multi_school_experience",
    "evidence_strength",
  ];

  for (const dim of dimensions) {
    if (!(dim in config.weights)) {
      errors.push(`Missing weight for dimension: ${dim}`);
    }
  }

  const totalWeight = Object.values(config.weights).reduce((sum, w) => sum + w, 0);
  if (totalWeight !== 100) {
    errors.push(`Weights must sum to 100, got ${totalWeight}`);
  }

  for (const [dim, w] of Object.entries(config.weights)) {
    if (w < 0 || w > 100) {
      errors.push(`Weight for ${dim} must be between 0 and 100, got ${w}`);
    }
  }

  // Validate category thresholds are ordered
  const thresholds = config.categoryThresholds;
  if (thresholds.high < thresholds.medium) {
    errors.push("high threshold must be >= medium threshold");
  }
  if (thresholds.medium < thresholds.low) {
    errors.push("medium threshold must be >= low threshold");
  }
  if (thresholds.low < thresholds.insufficient_evidence) {
    errors.push("low threshold must be >= insufficient_evidence threshold");
  }

  return { valid: errors.length === 0, errors };
}

/** Determine relevance category from overall score using thresholds. */
export function categorizeRelevance(
  score: number,
  thresholds: Record<RelevanceCategory, number>,
): RelevanceCategory {
  if (score >= thresholds.high) return "high";
  if (score >= thresholds.medium) return "medium";
  if (score >= thresholds.low) return "low";
  return "insufficient_evidence";
}
