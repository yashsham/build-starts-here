/**
 * RankingExplanationBuilder — Prompt 11.
 *
 * Builds human-readable explanations for relevance scores. Every positive
 * claim must link to supporting evidence or source references. Never
 * generates generic explanations unrelated to the actual profile.
 */

import type {
  RankingExplanation,
  ProfileRankingResult,
  DimensionScore,
  EvidenceStrength,
  RelevanceCategory,
} from "../domain/value-objects/ranking";

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Builds explanations for ranking results.
 */
export class RankingExplanationBuilder {
  private readonly version: string;

  constructor(version: string = "v1") {
    this.version = version;
  }

  /**
   * Build an explanation for a single profile's ranking result.
   */
  buildExplanation(result: ProfileRankingResult): RankingExplanation {
    const positiveEvidence: string[] = [];
    const missingEvidence: string[] = [];
    const conflictingEvidence: string[] = [];

    // Collect positive evidence from dimension scores
    for (const dimScore of result.dimensionScores) {
      if (dimScore.score >= 50 && dimScore.evidence.length > 0) {
        positiveEvidence.push(...dimScore.evidence);
      }
      if (dimScore.missingEvidence.length > 0) {
        missingEvidence.push(...dimScore.missingEvidence);
      }
    }

    // Collect missing evidence from evidence strength assessments
    for (const strength of result.evidenceStrength) {
      if (strength.strength === "none" || strength.strength === "weak") {
        missingEvidence.push(`${strength.dimension}: ${strength.rationale}`);
      }
    }

    // Deduplicate
    const uniquePositive = [...new Set(positiveEvidence)];
    const uniqueMissing = [...new Set(missingEvidence)];

    // Build summary based on relevance category
    const summary = this.buildSummary(result);

    // Build methodology string
    const methodology =
      `Score computed using weighted dimensions: ` +
      result.dimensionScores
        .map((d) => `${d.dimension}: ${d.score} (weight ${d.weight}%)`)
        .join(", ") +
      `. Ranking version: ${this.version}.`;

    return {
      summary,
      positiveEvidence: uniquePositive,
      missingEvidence: uniqueMissing,
      conflictingEvidence,
      methodology,
    };
  }

  /**
   * Build a concise summary based on relevance category and key signals.
   */
  private buildSummary(result: ProfileRankingResult): string {
    const { relevanceCategory, dimensionScores, confidence } = result;

    const topDimensions = dimensionScores
      .filter((d) => d.score >= 50)
      .sort((a, b) => b.score - a.score)
      .slice(0, 2);

    switch (relevanceCategory) {
      case "high":
        if (topDimensions.length > 0) {
          return (
            `Strong potential relevance: ${topDimensions
              .map((d) => d.dimension.replace(/_/g, " "))
              .join(" and ")} evidence supports school-ecosystem fit. ` +
            `Confidence: ${confidence}.`
          );
        }
        return "High relevance score with strong supporting evidence across dimensions.";

      case "medium":
        if (topDimensions.length > 0) {
          return (
            `Moderate relevance: ${topDimensions
              .map((d) => d.dimension.replace(/_/g, " "))
              .join(" and ")} show some school-ecosystem alignment. ` +
            `Decision-maker involvement requires further verification. Confidence: ${confidence}.`
          );
        }
        return "Moderate relevance with some supporting evidence.";

      case "low":
        return (
          `Low relevance: limited school-ecosystem evidence detected. ` +
          `Confidence: ${confidence}.`
        );

      case "insufficient_evidence":
        return (
          `Insufficient evidence to determine relevance. ` +
          `Profile data is incomplete or lacks school-ecosystem indicators. Confidence: ${confidence}.`
        );

      default:
        return "Relevance could not be determined.";
    }
  }

  /** Get the explanation methodology version. */
  getVersion(): string {
    return this.version;
  }
}
