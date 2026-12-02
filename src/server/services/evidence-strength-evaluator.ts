/**
 * EvidenceStrengthEvaluator — Prompt 11.
 *
 * Evaluates the strength of supporting evidence for each scoring dimension.
 * Keeps evidence strength separate from relevance scoring so Prompt 12 (or UI)
 * can apply different weighting strategies.
 *
 * Rules:
 * - Never equate embedding similarity with verified expertise.
 * - Missing data is "none" strength, not negative evidence.
 * - Conflicting evidence reduces confidence or triggers review.
 * - Every positive claim must link to supporting evidence or source references.
 */

import type {
  EvidenceStrength,
  ScoringDimension,
  AnalysisConfidence,
} from "../domain/value-objects/ranking";
import type { ProfileAssessment, AnalysisEvidence } from "../domain/entities/profile-analysis";
import type { CategorySimilarity } from "../domain/value-objects/semantic";

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Evaluates evidence strength for a single dimension.
 *
 * Evidence sources (in priority order):
 *  1. LLM assessment evidence quotes (source-supported)
 *  2. Embedding similarity (supporting semantic evidence only)
 *  3. Profile enrichment fields (source_provided)
 */
export class EvidenceStrengthEvaluator {
  /**
   * Evaluate evidence strength for all dimensions based on LLM assessment
   * and semantic similarity results.
   */
  evaluateEvidenceStrength(
    dimension: ScoringDimension,
    assessment: ProfileAssessment | null,
    similarity: CategorySimilarity | null,
    enrichmentFields: Record<string, string | null>,
  ): EvidenceStrength {
    const supportingQuotes: string[] = [];
    const sourceReferences: string[] = [];
    let strength: EvidenceStrength["strength"] = "none";
    let score = 0;
    let rationale = "";

    // Collect LLM assessment evidence for this dimension
    const llmEvidence = this.getLLMEvidenceForDimension(assessment, dimension);
    if (llmEvidence.quotes.length > 0) {
      supportingQuotes.push(...llmEvidence.quotes);
      sourceReferences.push(...llmEvidence.references);
    }

    // Collect enrichment field evidence
    const enrichmentEvidence = this.getEnrichmentEvidenceForDimension(
      dimension,
      enrichmentFields,
    );
    if (enrichmentEvidence.quotes.length > 0) {
      supportingQuotes.push(...enrichmentEvidence.quotes);
      sourceReferences.push(...enrichmentEvidence.references);
    }

    // Embedding similarity is supporting evidence only, not proof
    const embeddingContribution = similarity
      ? Math.round(similarity.similarity * 100)
      : 0;

    // Determine strength based on available evidence
    const hasDirectEvidence = supportingQuotes.length > 0;
    const hasSemanticEvidence = similarity && similarity.similarity >= 0.3;

    if (hasDirectEvidence) {
      // Direct LLM evidence is the strongest signal
      strength = "strong";
      score = Math.min(80 + embeddingContribution * 0.2, 100);
      rationale =
        "Direct source-supported evidence from LLM assessment and profile fields.";
    } else if (hasSemanticEvidence) {
      // Semantic similarity alone is supporting evidence only
      strength = "weak";
      score = Math.round(embeddingContribution * 0.5);
      rationale =
        "Semantic similarity supports relevance but lacks direct source evidence.";
    } else if (Object.values(enrichmentFields).some((v) => v !== null)) {
      // Some profile fields exist but no direct evidence
      strength = "weak";
      score = 20;
      rationale =
        "Profile fields present but no direct evidence for this dimension.";
    } else {
      strength = "none";
      score = 0;
      rationale = "No supporting evidence available for this dimension.";
    }

    // Confidence is derived from evidence strength, not relevance
    const strengthToConfidence: Record<
      EvidenceStrength["strength"],
      AnalysisConfidence
    > = {
      strong: "high",
      moderate: "medium",
      weak: "low",
      none: "low",
    };
    const confidence = strengthToConfidence[strength];

    return {
      dimension,
      strength,
      score,
      rationale,
      supportingQuotes,
      sourceReferences,
    };
  }

  /**
   * Get LLM assessment evidence for a specific dimension.
   */
  private getLLMEvidenceForDimension(
    assessment: ProfileAssessment | null,
    dimension: ScoringDimension,
  ): { quotes: string[]; references: string[] } {
    if (!assessment) return { quotes: [], references: [] };

    const quotes: string[] = [];
    const references: string[] = [];

    // Map dimensions to LLM assessment indicators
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
      evidence_strength: [], // evidence strength is meta, no direct indicator
    };

    const indicators = indicatorMap[dimension] ?? [];

    for (const indicator of indicators) {
      if (assessment.indicators.includes(indicator)) {
        const matchingEvidence = assessment.evidence.filter(
          (e) => e.field === indicator,
        );
        for (const ev of matchingEvidence) {
          quotes.push(ev.quote);
          references.push(ev.sourceUrl ?? `profile-analysis:${indicator}`);
        }
      }
    }

    // Also use rationale as supporting evidence
    if (assessment.rationale) {
      quotes.push(assessment.rationale);
      references.push("profile-analysis:rationale");
    }

    return { quotes, references };
  }

  /**
   * Get enrichment field evidence for a specific dimension.
   */
  private getEnrichmentEvidenceForDimension(
    dimension: ScoringDimension,
    fields: Record<string, string | null>,
  ): { quotes: string[]; references: string[] } {
    const quotes: string[] = [];
    const references: string[] = [];

    const fieldMap: Record<ScoringDimension, string[]> = {
      school_ecosystem: ["currentRole", "organization", "headline"],
      decision_maker_relationships: ["currentRole", "organization", "headline"],
      k12_b2b_professional: ["currentRole", "organization", "headline"],
      multi_school_experience: ["currentRole", "organization", "headline"],
      evidence_strength: ["currentRole", "organization", "headline", "location"],
    };

    const relevantFields = fieldMap[dimension] ?? [];

    for (const field of relevantFields) {
      const value = fields[field];
      if (value) {
        quotes.push(value);
        references.push(`profile:${field}`);
      }
    }

    return { quotes, references };
  }
}
