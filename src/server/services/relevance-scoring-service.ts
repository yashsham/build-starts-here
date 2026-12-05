/**
 * RelevanceScoringService — Prompt 11.
 *
 * Orchestrates explainable relevance scoring for commenter profiles.
 * Combines LLM classification (Prompt 09), embedding similarity (Prompt 10),
 * and enrichment data (Prompt 08) into weighted dimension scores and an
 * overall relevance score.
 *
 * Pipeline per profile:
 *  1. Retrieve analysis and semantic results
 *  2. Evaluate each scoring dimension
 *  3. Validate evidence supporting each score
 *  4. Calculate weighted relevance
 *  5. Calculate evidence confidence separately
 *  6. Generate explanation
 *  7. Assign relevance category
 *  8. Persist score and ranking version
 *
 * Scoring is deterministic for identical versioned inputs and configuration.
 * No LLM calls are made for scoring arithmetic.
 */

import type { AppConfig } from "../config/env";
import type {
  CommenterProfile,
  ProfileAnalysis,
  ProfileAssessment,
  AnalysisConfidence,
} from "../domain/entities";
import type {
  AggregatedRankingResult,
  DimensionScore,
  ProfileRankingResult,
  RankingConfiguration,
  RankingStatus,
  RelevanceCategory,
  ScoringDimension,
} from "../domain/value-objects/ranking";
import {
  validateRankingConfiguration,
  categorizeRelevance,
  DEFAULT_RANKING_CONFIGURATION,
} from "../domain/value-objects/ranking";
import type { EvidenceStrength } from "../domain/value-objects/ranking";
import type { CategorySimilarity } from "../domain/value-objects/semantic";
import type {
  CommenterProfileRepository,
  DiscoveryRunRepository,
  ProfileAnalysisRepository,
  RelevanceScoreRepository,
} from "../domain/interfaces/repositories";
import type { SupabaseGateway } from "../domain/interfaces/services";
import { ConfigurationError, DependencyError } from "../utils/errors";
import { mapWithConcurrency } from "../utils/concurrency";
import { SystemClock } from "../utils/clock";
import { EvidenceStrengthEvaluator } from "./evidence-strength-evaluator";
import { ScoringDimensionEvaluator } from "./scoring-dimension-evaluator";
import { RankingExplanationBuilder } from "./ranking-explanation-builder";
import type { LangSmithTracer } from "./langsmith-tracer";

const MAX_SCORING_CONCURRENCY = 3;
const PROVIDER_TIMEOUT_MS = 10000;
const RANKING_VERSION = "v1";

function nowIso(): string {
  return new Date().toISOString();
}

export class RelevanceScoringService {
  private readonly config: AppConfig;
  private readonly supabase: SupabaseGateway;
  private readonly clock: SystemClock;
  private readonly discoveryRunRepository: DiscoveryRunRepository;
  private readonly commenterProfileRepository: CommenterProfileRepository;
  private readonly profileAnalysisRepository: ProfileAnalysisRepository;
  private readonly relevanceScoreRepository: RelevanceScoreRepository;

  private readonly dimensionEvaluator: ScoringDimensionEvaluator;
  private readonly evidenceEvaluator: EvidenceStrengthEvaluator;
  private readonly explanationBuilder: RankingExplanationBuilder;

  private readonly maxConcurrency: number;
  private readonly timeoutMs: number;
  private readonly rankingConfiguration: RankingConfiguration;
  private readonly tracer: LangSmithTracer | null;

  constructor(
    config: AppConfig,
    supabase: SupabaseGateway,
    repositories: {
      discoveryRuns: DiscoveryRunRepository;
      commenterProfiles: CommenterProfileRepository;
      profileAnalyses: ProfileAnalysisRepository;
      relevanceScores: RelevanceScoreRepository;
    },
    rankingConfiguration: RankingConfiguration = DEFAULT_RANKING_CONFIGURATION,
    options: {
      maxConcurrency?: number;
      timeoutMs?: number;
      tracer?: LangSmithTracer | null;
    } = {},
  ) {
    const validation = validateRankingConfiguration(rankingConfiguration);
    if (!validation.valid) {
      throw new ConfigurationError(
        "Invalid ranking configuration.",
        validation.errors.map((e) => ({ path: "rankingConfiguration", message: e })),
      );
    }

    this.config = config;
    this.supabase = supabase;
    this.clock = new SystemClock();
    this.discoveryRunRepository = repositories.discoveryRuns;
    this.commenterProfileRepository = repositories.commenterProfiles;
    this.profileAnalysisRepository = repositories.profileAnalyses;
    this.relevanceScoreRepository = repositories.relevanceScores;

    this.dimensionEvaluator = new ScoringDimensionEvaluator();
    this.evidenceEvaluator = new EvidenceStrengthEvaluator();
    this.explanationBuilder = new RankingExplanationBuilder();

    this.maxConcurrency = options.maxConcurrency ?? MAX_SCORING_CONCURRENCY;
    this.timeoutMs = options.timeoutMs ?? PROVIDER_TIMEOUT_MS;
    this.rankingConfiguration = rankingConfiguration;
    this.tracer = options.tracer ?? null;
  }

  /** Get the ranking configuration. */
  getConfiguration(): RankingConfiguration {
    return this.rankingConfiguration;
  }

  /**
   * Score and rank all commenter profiles for a discovery run.
   *
   * Steps:
   *  1. Retrieve commenter profiles for the run
   *  2. Retrieve analysis and semantic results for each profile
   *  3. Evaluate each scoring dimension
   *  4. Validate evidence supporting each score
   *  5. Calculate weighted relevance
   *  6. Calculate evidence confidence separately
   *  7. Generate explanation
   *  8. Assign relevance category
   *  9. Persist score and ranking version
   * 10. Return aggregated results
   */
  async scoreProfilesForRun(
    workspaceId: string,
    runId: string,
    sourceId: string,
    sourceKind: string,
    providerId: string | null,
    semanticResults: Map<
      string,
      {
        categorySimilarities: Array<{
          categoryId: string;
          categoryLabel: string;
          similarity: number;
          evidence: string[];
          source: string;
        }>;
        maxSimilarity: number;
        bestMatchCategory: string | null;
      }
    >,
  ): Promise<AggregatedRankingResult> {
    const startedAt = nowIso();
    const parentRunId = crypto.randomUUID();
    const startedAtMs = Date.now();

    const existingRun = await this.discoveryRunRepository.findById(runId);
    if (!existingRun) {
      throw new DependencyError(`Discovery run "${runId}" not found.`);
    }

    // Step 1: Retrieve commenter profiles for the run (full pagination)
    const profiles: CommenterProfile[] = [];
    let offset = 0;
    const limit = 100;
    let hasMore = true;

    while (hasMore) {
      const page = await this.commenterProfileRepository.findByRun(runId, {
        limit,
        offset,
      });
      profiles.push(...page.items);
      hasMore = page.pagination.hasMore;
      offset += page.items.length;
    }

    if (profiles.length === 0) {
      const completedAt = nowIso();
      return this.withScoringTrace(
        this.buildAggregatedResult(
          runId,
          workspaceId,
          sourceId,
          "completed",
          startedAt,
          completedAt,
          0,
          0,
          0,
          0,
          [],
          [],
          null,
        ),
        parentRunId,
        startedAtMs,
      );
    }

    // Step 2-8: Score each profile
    const perProfile: ProfileRankingResult[] = [];
    let profilesRanked = 0;
    const profilesSkipped = 0;
    let profilesFailed = 0;
    const warnings: string[] = [];

    const scoringResults = await mapWithConcurrency(
      profiles,
      this.maxConcurrency,
      async (profile) =>
        this.scoreSingleProfile(
          profile,
          runId,
          workspaceId,
          sourceId,
          sourceKind,
          providerId,
          semanticResults.get(profile.id),
        ),
    );

    for (const result of scoringResults) {
      if (result.error) {
        profilesFailed += 1;
        warnings.push(...result.warnings);
        continue;
      }

      // Persist the score
      try {
        await this.relevanceScoreRepository.save({
          id: crypto.randomUUID(),
          commenterId: result.commenterId,
          discoveryRunId: runId,
          analysisId: result.commenterId, // link to analysis by commenterId as fallback
          overallScore: result.overallScore,
          scoreBreakdown: {
            components: {
              semanticRelevance:
                result.dimensionScores.find((d) => d.dimension === "school_ecosystem")?.score ?? 0,
              decisionAuthority:
                result.dimensionScores.find((d) => d.dimension === "decision_maker_relationships")
                  ?.score ?? 0,
              schoolEcosystem:
                result.dimensionScores.find((d) => d.dimension === "school_ecosystem")?.score ?? 0,
              engagementDepth:
                result.dimensionScores.find((d) => d.dimension === "multi_school_experience")
                  ?.score ?? 0,
              evidenceQuality:
                result.dimensionScores.find((d) => d.dimension === "evidence_strength")?.score ?? 0,
            },
            weights: this.rankingConfiguration.weights,
          },
          explanation: result.explanation.summary,
          rankingVersion: this.rankingConfiguration.version,
          evidenceStrength: result.confidence,
          confidence: result.confidence,
        } as never);

        profilesRanked += 1;
        perProfile.push(result);
      } catch (error) {
        profilesFailed += 1;
        warnings.push(
          `Score persistence failed for ${result.commenterId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // Step 9: Determine overall status
    const completedAt = nowIso();
    const hasAnyFailure = profilesFailed > 0;
    const allSkipped = profilesSkipped === profiles.length;
    const overallStatus: RankingStatus = allSkipped
      ? "completed"
      : hasAnyFailure
        ? "partial"
        : "completed";

    return this.withScoringTrace(
      this.buildAggregatedResult(
        runId,
        workspaceId,
        sourceId,
        overallStatus,
        startedAt,
        completedAt,
        profiles.length,
        profilesRanked,
        profilesSkipped,
        profilesFailed,
        perProfile,
        warnings,
        null,
      ),
      parentRunId,
      startedAtMs,
    );
  }

  /**
   * Records the LangSmith parent run for a relevance scoring pass and returns
   * the unchanged result.
   */
  private async withScoringTrace(
    result: AggregatedRankingResult,
    parentRunId: string,
    startedAtMs: number,
  ): Promise<AggregatedRankingResult> {
    const tracer = this.tracer;
    if (tracer?.enabled) {
      const categories = new Map<string, number>();
      for (const profile of result.perProfile) {
        categories.set(
          profile.relevanceCategory,
          (categories.get(profile.relevanceCategory) ?? 0) + 1,
        );
      }

      await tracer.recordRun({
        id: parentRunId,
        name: "relevance_scoring",
        runType: "chain",
        inputs: {
          runId: result.runId,
          profileCount: result.totalProfiles,
          rankingVersion: this.rankingConfiguration.version,
        },
        outputs: {
          scoredCount: result.profilesRanked,
          categories: Object.fromEntries(categories),
          status: result.status,
          failedCount: result.profilesFailed,
        },
        startTime: startedAtMs,
        endTime: Date.now(),
        error: result.error ? new Error(result.error.message) : null,
        tags: ["relevance_scoring"],
        metadata: { runId: result.runId },
      });
    }

    return result;
  }

  /**
   * Score a single commenter profile.
   */
  private async scoreSingleProfile(
    profile: CommenterProfile,
    runId: string,
    workspaceId: string,
    sourceId: string,
    sourceKind: string,
    providerId: string | null,
    semanticResult:
      | {
          categorySimilarities: Array<{
            categoryId: string;
            categoryLabel: string;
            similarity: number;
            evidence: string[];
            source: string;
          }>;
          maxSimilarity: number;
          bestMatchCategory: string | null;
        }
      | undefined,
  ): Promise<ProfileRankingResult & { error?: { code: string; message: string } }> {
    // Retrieve LLM analysis for this profile
    const analysis = await this.profileAnalysisRepository.findByRunAndCommenter(runId, profile.id);
    const assessment = analysis?.assessment ?? null;

    // Build enrichment fields map
    const enrichmentFields: Record<string, string | null> = {
      currentRole: profile.currentRole,
      organization: profile.organization,
      headline: profile.headline,
      location: profile.location,
      displayName: profile.displayName,
      canonicalProfileUrl: profile.canonicalProfileUrl,
    };

    // Find best semantic similarity for school ecosystem dimension
    let bestSimilarity: CategorySimilarity | null = null;
    if (semanticResult && semanticResult.categorySimilarities.length > 0) {
      bestSimilarity = semanticResult.categorySimilarities.reduce(
        (best, curr) => (curr.similarity > best!.similarity ? curr : best!),
        semanticResult.categorySimilarities[0]!,
      ) as CategorySimilarity;
    }

    // Evaluate each dimension
    const dimensions: ScoringDimension[] = [
      "school_ecosystem",
      "decision_maker_relationships",
      "k12_b2b_professional",
      "multi_school_experience",
      "evidence_strength",
    ];

    const dimensionScores: DimensionScore[] = [];
    for (const dim of dimensions) {
      const similarity = dim === "school_ecosystem" ? (bestSimilarity ?? null) : null;
      const weight = this.rankingConfiguration.weights[dim];

      const dimScore = this.dimensionEvaluator.evaluateDimension(
        dim,
        weight,
        assessment,
        similarity,
        enrichmentFields,
      );
      dimensionScores.push(dimScore);
    }

    // Evaluate evidence strength for each dimension
    const evidenceStrength: EvidenceStrength[] = [];
    for (const dim of dimensions) {
      const similarity = dim === "school_ecosystem" ? (bestSimilarity ?? null) : null;
      const strength = this.evidenceEvaluator.evaluateEvidenceStrength(
        dim,
        assessment,
        similarity,
        enrichmentFields,
      );
      evidenceStrength.push(strength);
    }

    // Calculate overall weighted score
    const overallScore = Math.round(dimensionScores.reduce((sum, d) => sum + d.weightedScore, 0));

    // Assign relevance category
    const relevanceCategory = categorizeRelevance(
      overallScore,
      this.rankingConfiguration.categoryThresholds,
    );

    // Evidence confidence is separate from relevance
    const evidenceConfidence: AnalysisConfidence = evidenceStrength.some(
      (e) => e.strength === "strong",
    )
      ? "high"
      : evidenceStrength.some((e) => e.strength === "moderate")
        ? "medium"
        : evidenceStrength.some((e) => e.strength === "weak")
          ? "low"
          : "low";

    // Build explanation
    const explanation = this.explanationBuilder.buildExplanation({
      commenterId: profile.id,
      overallScore,
      dimensionScores,
      evidenceStrength,
      relevanceCategory,
      confidence: evidenceConfidence,
      explanation: {
        summary: "",
        positiveEvidence: [],
        missingEvidence: [],
        conflictingEvidence: [],
        methodology: "",
      },
      rankingVersion: this.rankingConfiguration.version,
      computedAt: nowIso(),
      warnings: [],
    } as ProfileRankingResult);

    // Build warnings for missing/conflicting evidence
    const dimensionWarnings: string[] = [];
    for (const dimScore of dimensionScores) {
      if (dimScore.missingEvidence.length > 0) {
        dimensionWarnings.push(
          `${dimScore.dimension}: missing evidence for ${dimScore.missingEvidence.join(", ")}`,
        );
      }
    }

    return {
      commenterId: profile.id,
      overallScore,
      dimensionScores,
      evidenceStrength,
      relevanceCategory,
      confidence: evidenceConfidence,
      explanation,
      rankingVersion: this.rankingConfiguration.version,
      computedAt: nowIso(),
      warnings: dimensionWarnings,
    };
  }

  private buildAggregatedResult(
    runId: string,
    workspaceId: string,
    sourceId: string,
    status: RankingStatus,
    startedAt: string,
    completedAt: string,
    totalProfiles: number,
    profilesRanked: number,
    profilesSkipped: number,
    profilesFailed: number,
    perProfile: ProfileRankingResult[],
    warnings: string[],
    error: { code: string; message: string } | null,
  ): AggregatedRankingResult {
    return {
      runId,
      workspaceId,
      sourceId,
      status,
      startedAt,
      completedAt,
      totalProfiles,
      profilesRanked,
      profilesSkipped,
      profilesFailed,
      rankingConfiguration: this.rankingConfiguration,
      perProfile,
      warnings,
      error,
    };
  }
}
