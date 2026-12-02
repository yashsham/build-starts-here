import type { AnalysisConfidence } from "./profile-analysis";

export interface ScoreComponents {
  semanticRelevance: number;
  decisionAuthority: number;
  schoolEcosystem: number;
  engagementDepth: number;
  evidenceQuality: number;
}

export interface ScoreWeights {
  semanticRelevance: number;
  decisionAuthority: number;
  schoolEcosystem: number;
  engagementDepth: number;
  evidenceQuality: number;
}

/**
 * Explainable ranking output. Component scores and weights are stored so the
 * UI and exports can show why a profile ranked where it did. Rank itself is
 * derived at query time to avoid stale stored positions.
 */
export interface RelevanceScore {
  analysisId: string;
  runId: string;
  commenterId: string;
  total: number;
  components: ScoreComponents;
  weights: ScoreWeights;
  rationale: string;
  confidence: AnalysisConfidence;
  computedAt: string;
}
