/**
 * ScoringDimensionEvaluator — Prompt 11.
 *
 * Evaluates individual scoring dimensions for a commenter profile:
 *  - School ecosystem relevance (30%)
 *  - Decision-maker relationships (25%)
 *  - K12/B2B professional relevance (20%)
 *  - Multi-school experience (15%)
 *
 * Each dimension score is 0-100 and is based on LLM assessment,
 * embedding similarity, and enrichment fields. Never uses keyword
 * matching as the only scoring method.
 */

import type {
  DimensionScore,
  ScoringDimension,
  AnalysisConfidence,
} from "../domain/value-objects/ranking";
import type { ProfileAssessment, AnalysisEvidence } from "../domain/entities/profile-analysis";
import type { CategorySimilarity } from "../domain/value-objects/semantic";

export type { AnalysisConfidence };

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Evaluates a single scoring dimension for a profile.
 *
 * Combines LLM classification (primary), embedding similarity
 * (supporting), and enrichment fields (context) into a 0-100 score.
 */
export class ScoringDimensionEvaluator {
  /**
   * Evaluate a dimension score for a profile.
   *
   * LLM assessment provides the primary signal. Embedding similarity
   * is supporting evidence only. Enrichment fields provide context.
   * Missing evidence is explicitly tracked, not treated as negative.
   */
  evaluateDimension(
    dimension: ScoringDimension,
    weight: number,
    assessment: ProfileAssessment | null,
    similarity: CategorySimilarity | null,
    enrichmentFields: Record<string, string | null>,
  ): DimensionScore {
    // Primary signal: LLM assessment confidence for relevant indicators
    const llmSignal = this.getLLMSignal(assessment, dimension);

    // Supporting signal: embedding similarity (0-100)
    const embeddingSignal = similarity
      ? Math.round(similarity.similarity * 100)
      : 0;

    // Context signal: enrichment field completeness (0-100)
    const contextSignal = this.getContextSignal(dimension, enrichmentFields);

    // Combine: LLM is primary (70%), embedding is supporting (20%), context is
    // supplementary (10%). This prevents double-counting because each signal
    // measures a different aspect.
    const score = Math.round(
      llmSignal.score * 0.7 +
        embeddingSignal * 0.2 +
        contextSignal * 0.1,
    );

    const weightedScore = Math.round((score * weight) / 100);

    // Collect evidence references
    const evidence: string[] = [];
    const evidenceReferences: string[] = [];
    const missingEvidence: string[] = [];

    if (assessment) {
      const dimEvidence = assessment.evidence.filter((e) =>
        this.isEvidenceForDimension(e.field, dimension),
      );
      for (const ev of dimEvidence) {
        evidence.push(ev.quote);
        evidenceReferences.push(ev.sourceUrl ?? "profile-analysis");
      }
    }

    if (similarity) {
      evidence.push(
        `Semantic similarity to ${similarity.categoryLabel}: ${(similarity.similarity * 100).toFixed(0)}%`,
      );
      evidenceReferences.push(`embedding:${similarity.categoryId}`);
    }

    // Track missing evidence explicitly
    const requiredFields = this.getRequiredFields(dimension);
    for (const field of requiredFields) {
      if (!enrichmentFields[field]) {
        missingEvidence.push(field);
      }
    }

    // Confidence is based on signal strength, not relevance
    const confidence: AnalysisConfidence =
      llmSignal.confidence === "high" ||
        (llmSignal.confidence === "medium" && embeddingSignal > 50)
        ? "high"
        : llmSignal.confidence === "medium" || embeddingSignal > 30
          ? "medium"
          : "low";

    return {
      dimension,
      score: Math.max(0, Math.min(100, score)),
      weight,
      weightedScore,
      evidence,
      evidenceReferences,
      missingEvidence,
      confidence,
    };
  }

  /**
   * Get LLM signal strength for a dimension (0-100).
   */
  private getLLMSignal(
    assessment: ProfileAssessment | null,
    dimension: ScoringDimension,
  ): { score: number; confidence: AnalysisConfidence } {
    if (!assessment) {
      return { score: 0, confidence: "low" };
    }

    // Map dimensions to LLM indicators and assessment fields
    const indicatorMap: Record<ScoringDimension, string[]> = {
      school_ecosystem: [
        "education_consultant",
        "former_principal",
        "school_director",
        "school_owner",
        "trustee",
        "education_entrepreneur",
        "school_network_professional",
      ],
      decision_maker_relationships: ["school_decision_maker_relationships"],
      k12_b2b_professional: [
        "education_consultant",
        "education_entrepreneur",
        "school_network_professional",
      ],
      multi_school_experience: ["multi_school_experience", "school_network_professional"],
      evidence_strength: [],
    };

    const indicators = indicatorMap[dimension] ?? [];
    const detectedIndicators = assessment.indicators.filter((i) =>
      indicators.includes(i),
    );

    if (detectedIndicators.length === 0) {
      return { score: 0, confidence: "low" };
    }

    // Base score from schoolEcosystemRelevance or decisionAuthority
    let baseScore = 0;
    if (dimension === "school_ecosystem") {
      baseScore = assessment.schoolEcosystemRelevance;
    } else if (dimension === "decision_maker_relationships") {
      baseScore = assessment.decisionAuthority;
    } else {
      baseScore = Math.round(
        (assessment.schoolEcosystemRelevance + assessment.decisionAuthority) / 2,
      );
    }

    // Adjust for confidence
    let confidenceMultiplier = 1.0;
    if (assessment.confidence === "low") confidenceMultiplier = 0.6;
    if (assessment.confidence === "medium") confidenceMultiplier = 0.8;

    return {
      score: Math.round(baseScore * confidenceMultiplier),
      confidence: assessment.confidence,
    };
  }

  /**
   * Get context signal from enrichment fields (0-100).
   */
  private getContextSignal(
    dimension: ScoringDimension,
    fields: Record<string, string | null>,
  ): number {
    const relevantFields = this.getRequiredFields(dimension);
    let present = 0;
    for (const field of relevantFields) {
      if (fields[field]) present += 1;
    }
    return relevantFields.length > 0
      ? Math.round((present / relevantFields.length) * 100)
    : 0;
  }

  /**
   * Check if evidence is relevant to a dimension.
   */
  private isEvidenceForDimension(field: string, dimension: ScoringDimension): boolean {
    const indicatorMap: Record<ScoringDimension, string[]> = {
      school_ecosystem: [
        "education_consultant",
        "former_principal",
        "school_director",
        "school_owner",
        "trustee",
        "education_entrepreneur",
        "school_network_professional",
      ],
      decision_maker_relationships: ["school_decision_maker_relationships"],
      k12_b2b_professional: [
        "education_consultant",
        "education_entrepreneur",
        "school_network_professional",
      ],
      multi_school_experience: ["multi_school_experience", "school_network_professional"],
      evidence_strength: [],
    };
    return indicatorMap[dimension]?.includes(field) ?? false;
  }

  /**
   * Get required enrichment fields for a dimension.
   */
  private getRequiredFields(dimension: ScoringDimension): string[] {
    const fieldMap: Record<ScoringDimension, string[]> = {
      school_ecosystem: ["currentRole", "organization"],
      decision_maker_relationships: ["currentRole", "organization"],
      k12_b2b_professional: ["currentRole", "organization", "headline"],
      multi_school_experience: ["currentRole", "organization"],
      evidence_strength: ["currentRole", "organization", "headline", "location"],
    };
    return fieldMap[dimension] ?? [];
  }
}
