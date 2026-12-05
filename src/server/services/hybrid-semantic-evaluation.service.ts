/**
 * HybridSemanticEvaluationService — Prompt 10.
 *
 * Combines embedding similarity with structured LLM classification from
 * Prompt 09 to produce hybrid semantic evaluation results. Preserves each
 * signal separately so Prompt 11 can implement a transparent ranking
 * strategy. When signals conflict, flags the discrepancy for evidence
 * review rather than manufacturing certainty.
 *
 * Does not replace Prompt 09 classification. Keeps semantic similarity
 * separate from final ranking.
 */

import type {
  AggregatedSemanticResult,
  CategorySimilarity,
  ProfileSimilarityResult,
  SemanticDocument,
  TargetCategory,
  EmbeddingStatus,
  EmbeddingProviderId,
} from "../domain/value-objects/semantic";
import type { CommenterProfile, ProfileAssessment, ProfileAnalysis } from "../domain/entities";
import type {
  CommenterProfileRepository,
  DiscoveryRunRepository,
  ProfileAnalysisRepository,
} from "../domain/interfaces/repositories";
import type { SupabaseGateway } from "../domain/interfaces/services";
import {
  cosineSimilarity,
  cosineSimilarityBatch,
  normaliseVector,
} from "../utils/cosine-similarity";
import { SystemClock } from "../utils/clock";
import { createHash } from "node:crypto";
import type { LangSmithTracer } from "./langsmith-tracer";

/**
 * Maps a provider implementation id onto the persisted provider identifier.
 * Anything that is not the NVIDIA NIM adapter is recorded as "none".
 */
function toEmbeddingProviderId(providerId: string): EmbeddingProviderId {
  return providerId === "nvidia" ? "nvidia" : "none";
}

const MAX_EVALUATION_CONCURRENCY = 3;
const PROVIDER_TIMEOUT_MS = 30000;
const STALENESS_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours
const SIMILARITY_THRESHOLD = 0.3; // Below this, similarity is considered weak
const CONFLICT_THRESHOLD = 0.4; // Difference between LLM and embedding that triggers conflict flag

function nowIso(): string {
  return new Date().toISOString();
}

function buildProvenance(
  sourceId: string,
  sourceKind: string,
  providerId: string | null,
  method: string,
  refs: string[] = [],
) {
  return {
    sourceId,
    sourceKind: sourceKind as "demo" | "upload" | "manual_urls" | "licensed_provider",
    providerId,
    retrievedAt: nowIso(),
    extractionMethod: method,
    evidenceRefs: refs,
  };
}

function isStale(completedAt: string | null): boolean {
  if (!completedAt) return true;
  const elapsed = Date.now() - new Date(completedAt).getTime();
  return elapsed > STALENESS_THRESHOLD_MS;
}

export class HybridSemanticEvaluationService {
  private readonly supabase: SupabaseGateway;
  private readonly discoveryRunRepository: DiscoveryRunRepository;
  private readonly commenterProfileRepository: CommenterProfileRepository;
  private readonly profileAnalysisRepository: ProfileAnalysisRepository;

  private readonly maxConcurrency: number;
  private readonly timeoutMs: number;
  private readonly tracer: LangSmithTracer | null;

  constructor(
    supabase: SupabaseGateway,
    repositories: {
      discoveryRuns: DiscoveryRunRepository;
      commenterProfiles: CommenterProfileRepository;
      profileAnalyses: ProfileAnalysisRepository;
    },
    options: {
      maxConcurrency?: number;
      timeoutMs?: number;
      tracer?: LangSmithTracer | null;
    } = {},
  ) {
    this.supabase = supabase;
    this.discoveryRunRepository = repositories.discoveryRuns;
    this.commenterProfileRepository = repositories.commenterProfiles;
    this.profileAnalysisRepository = repositories.profileAnalyses;
    this.maxConcurrency = options.maxConcurrency ?? MAX_EVALUATION_CONCURRENCY;
    this.timeoutMs = options.timeoutMs ?? PROVIDER_TIMEOUT_MS;
    this.tracer = options.tracer ?? null;
  }

  /**
   * Evaluate semantic similarity for all commenter profiles in a discovery
   * run against target categories.
   *
   * Steps:
   *  1. Retrieve commenter profiles for the run
   *  2. Build semantic documents from profiles
   *  3. Generate embeddings using the EmbeddingService
   *  4. Generate or retrieve target-category embeddings
   *  5. Calculate cosine similarity between profile and target vectors
   *  6. Combine with LLM classification from Prompt 09
   *  7. Store category-level similarity results
   *  8. Return aggregated results
   */
  async evaluateSemanticSimilarityForRun(
    embeddingService: {
      embedDocuments: (
        documents: Array<{ commenterId: string; content: string; inputHash: string }>,
        expectedDimensions: number,
      ) => Promise<{
        results: Array<{
          commenterId: string;
          vector: number[];
          dimensions: number;
          modelId: string;
          provider: string;
          inputHash: string;
          latencyMs: number;
          tokensUsed: number | null;
          error: { code: string; message: string } | null;
        }>;
        cacheHits: number;
        providerLimitReached: boolean;
      }>;
      getProvider: () => {
        id: string;
        modelId: string;
        dimensions: number;
        enabled: boolean;
      };
    },
    targetCategories: Array<{
      id: string;
      label: string;
      description: string;
      semanticDocument: string;
    }>,
    workspaceId: string,
    runId: string,
    sourceId: string,
    sourceKind: string,
    providerId: string | null,
    expectedDimensions: number,
  ): Promise<AggregatedSemanticResult> {
    const startedAt = nowIso();
    const parentRunId = crypto.randomUUID();
    const startedAtMs = Date.now();

    const existingRun = await this.discoveryRunRepository.findById(runId);
    if (!existingRun) {
      throw new Error(`Discovery run "${runId}" not found.`);
    }

    // Step 1: Retrieve commenter profiles for the run
    const profiles = await this.commenterProfileRepository.findByRun(runId, {
      limit: 1000,
      offset: 0,
    });

    if (profiles.items.length === 0) {
      const completedAt = nowIso();
      return this.withSemanticTrace(
        {
          runId,
          workspaceId,
          sourceId,
          status: "completed",
          startedAt,
          completedAt,
          totalProfiles: 0,
          profilesEmbedded: 0,
          profilesSkipped: 0,
          profilesFailed: 0,
          embeddingProvider: toEmbeddingProviderId(embeddingService.getProvider().id),
          embeddingModel: embeddingService.getProvider().modelId,
          embeddingDimensions: embeddingService.getProvider().dimensions,
          providerLimitReached: false,
          cacheHits: 0,
          perProfile: [],
          warnings: [],
          error: null,
        },
        parentRunId,
        startedAtMs,
      );
    }

    // Step 2: Check if embedding provider is available
    const provider = embeddingService.getProvider();
    if (!provider.enabled) {
      // Fall back to LLM-only evaluation
      const fallbackResult = await this.evaluateWithLLMFallback(
        profiles.items,
        runId,
        workspaceId,
        sourceId,
        sourceKind,
        providerId,
        startedAt,
      );
      return this.withSemanticTrace(fallbackResult, parentRunId, startedAtMs);
    }

    // Step 3: Build semantic documents from profiles
    const semanticDocuments: Array<{
      commenterId: string;
      content: string;
      inputHash: string;
      fields: Array<{ name: string; value: string }>;
    }> = profiles.items.map((profile) => {
      const content = this.buildSemanticContent(profile);
      const inputHash = this.computeProfileHash(profile.id, content);
      return {
        commenterId: profile.id,
        content,
        inputHash,
        fields: [],
      };
    });

    // Step 4: Generate embeddings for profiles
    const embeddingResult = await embeddingService.embedDocuments(
      semanticDocuments.map((d) => ({
        commenterId: d.commenterId,
        content: d.content,
        inputHash: d.inputHash,
      })),
      expectedDimensions,
    );

    // Build embedding lookup by commenterId
    const embeddingByCommenter = new Map(
      embeddingResult.results
        .filter((r) => !r.error && r.vector.length > 0)
        .map((r) => [r.commenterId, r.vector]),
    );

    // Step 5: Generate target-category embeddings
    const targetCategoryEmbeddings = await this.generateTargetEmbeddings(
      targetCategories,
      embeddingService,
      expectedDimensions,
    );

    // Step 6-7: Calculate similarities and combine with LLM classification
    const perProfile: ProfileSimilarityResult[] = [];
    let profilesEmbedded = 0;
    const profilesSkipped = 0;
    let profilesFailed = 0;
    const warnings: string[] = [];

    for (const profile of profiles.items) {
      const vector = embeddingByCommenter.get(profile.id);

      if (!vector) {
        // No embedding available - use LLM fallback for this profile
        profilesFailed += 1;
        perProfile.push({
          commenterId: profile.id,
          categorySimilarities: [],
          maxSimilarity: 0,
          bestMatchCategory: null,
          embeddingError: {
            code: "EMBEDDING_UNAVAILABLE",
            message: "No embedding vector available for profile.",
          },
          warnings: ["Embedding unavailable; semantic similarity skipped."],
        });
        continue;
      }

      profilesEmbedded += 1;

      // Calculate similarities against target categories
      const categorySimilarities: CategorySimilarity[] = [];
      for (const target of targetCategories) {
        const targetVector = targetCategoryEmbeddings.get(target.id);
        if (!targetVector) continue;

        const { similarity, error } = cosineSimilarity(vector, targetVector);
        if (error || similarity === null) {
          categorySimilarities.push({
            categoryId: target.id,
            categoryLabel: target.label,
            similarity: 0,
            evidence: [],
            source: "embedding",
          });
          continue;
        }

        categorySimilarities.push({
          categoryId: target.id,
          categoryLabel: target.label,
          similarity,
          evidence: [target.description],
          source: "embedding",
        });
      }

      // Get LLM classification for this profile
      const llmAnalysis = await this.profileAnalysisRepository.findByRunAndCommenter(
        runId,
        profile.id,
      );

      // Combine embedding similarity with LLM classification
      const hybridResult = this.combineSignals(
        categorySimilarities,
        llmAnalysis?.assessment ?? null,
      );

      perProfile.push({
        commenterId: profile.id,
        categorySimilarities: hybridResult.similarities,
        maxSimilarity: hybridResult.maxSimilarity,
        bestMatchCategory: hybridResult.bestMatchCategory,
        embeddingError: null,
        warnings: hybridResult.warnings,
      });
    }

    // Step 8: Determine overall status
    const completedAt = nowIso();
    const hasAnyFailure = profilesFailed > 0;
    const allSkipped = profilesSkipped === profiles.items.length;
    const providerLimitReached = embeddingResult.providerLimitReached;

    const overallStatus: EmbeddingStatus = allSkipped
      ? "skipped"
      : hasAnyFailure
        ? "partial"
        : "completed";

    return this.withSemanticTrace(
      {
        runId,
        workspaceId,
        sourceId,
        status: overallStatus,
        startedAt,
        completedAt,
        totalProfiles: profiles.items.length,
        profilesEmbedded,
        profilesSkipped,
        profilesFailed,
        embeddingProvider: toEmbeddingProviderId(provider.id),
        embeddingModel: provider.modelId,
        embeddingDimensions: provider.dimensions,
        providerLimitReached,
        cacheHits: embeddingResult.cacheHits,
        perProfile,
        warnings,
        error:
          hasAnyFailure && profilesEmbedded === 0
            ? { code: "EMBEDDING_FAILED", message: "All profile embeddings failed." }
            : null,
      },
      parentRunId,
      startedAtMs,
    );
  }

  /**
   * Records the LangSmith parent run for a semantic evaluation and returns
   * the unchanged result.
   */
  private async withSemanticTrace(
    result: AggregatedSemanticResult,
    parentRunId: string,
    startedAtMs: number,
  ): Promise<AggregatedSemanticResult> {
    const tracer = this.tracer;
    if (tracer?.enabled) {
      const categories = new Map<string, number>();
      for (const profile of result.perProfile) {
        const category = profile.bestMatchCategory ?? "none";
        categories.set(category, (categories.get(category) ?? 0) + 1);
      }

      await tracer.recordRun({
        id: parentRunId,
        name: "semantic_evaluation",
        runType: "chain",
        inputs: {
          runId: result.runId,
          profileCount: result.totalProfiles,
          embeddingProvider: result.embeddingProvider,
          embeddingModel: result.embeddingModel,
          embeddingDimensions: result.embeddingDimensions,
        },
        outputs: {
          evaluatedCount: result.perProfile.length,
          categories: Object.fromEntries(categories),
          status: result.status,
          cacheHits: result.cacheHits,
        },
        startTime: startedAtMs,
        endTime: Date.now(),
        error: result.error ? new Error(result.error.message) : null,
        tags: ["semantic_evaluation"],
        metadata: { runId: result.runId },
      });
    }

    return result;
  }

  /**
   * Evaluate using LLM fallback when embeddings are unavailable.
   */
  private async evaluateWithLLMFallback(
    profiles: Array<{
      id: string;
      currentRole: string | null;
      organization: string | null;
      location: string | null;
      headline: string | null;
    }>,
    runId: string,
    workspaceId: string,
    sourceId: string,
    sourceKind: string,
    providerId: string | null,
    startedAt: string,
  ): Promise<AggregatedSemanticResult> {
    const perProfile: ProfileSimilarityResult[] = [];
    let profilesSkipped = 0;

    for (const profile of profiles) {
      const llmAnalysis = await this.profileAnalysisRepository.findByRunAndCommenter(
        runId,
        profile.id,
      );

      if (!llmAnalysis || !llmAnalysis.assessment) {
        profilesSkipped += 1;
        perProfile.push({
          commenterId: profile.id,
          categorySimilarities: [],
          maxSimilarity: 0,
          bestMatchCategory: null,
          embeddingError: {
            code: "NO_LLM_ANALYSIS",
            message: "No LLM analysis available for semantic fallback.",
          },
          warnings: ["Embeddings unavailable and no LLM analysis found."],
        });
        continue;
      }

      // Convert LLM assessment to category similarities based on detected indicators
      const categorySimilarities: CategorySimilarity[] = [];

      const indicatorMap: Record<string, string> = {
        education_consultant: "education_consultant",
        former_principal: "former_principal",
        school_director: "school_director",
        school_owner: "school_owner",
        trustee: "trustee",
        education_entrepreneur: "education_entrepreneur",
        school_network_professional: "school_network_professional",
        multi_school_experience: "multi_school_experience",
        school_decision_maker_relationships: "school_decision_maker_relationships",
      };

      for (const indicator of llmAnalysis.assessment.indicators) {
        const categoryId = indicatorMap[indicator] ?? indicator;
        categorySimilarities.push({
          categoryId,
          categoryLabel: categoryId,
          similarity:
            llmAnalysis.assessment.confidence === "high"
              ? 0.8
              : llmAnalysis.assessment.confidence === "medium"
                ? 0.6
                : 0.4,
          evidence: llmAnalysis.assessment.evidence
            .filter((e) => e.field === indicator)
            .map((e) => e.quote),
          source: "llm",
        });
      }

      const maxSimilarity =
        categorySimilarities.length > 0
          ? Math.max(...categorySimilarities.map((s) => s.similarity))
          : 0;

      perProfile.push({
        commenterId: profile.id,
        categorySimilarities,
        maxSimilarity,
        bestMatchCategory:
          maxSimilarity > 0
            ? categorySimilarities.reduce((prev, curr) =>
                curr.similarity > prev.similarity ? curr : prev,
              ).categoryId
            : null,
        embeddingError: null,
        warnings: ["Embeddings unavailable; using LLM classification fallback."],
      });

      profilesSkipped += 1;
    }

    const completedAt = nowIso();

    return {
      runId,
      workspaceId,
      sourceId,
      status: "completed",
      startedAt,
      completedAt,
      totalProfiles: profiles.length,
      profilesEmbedded: 0,
      profilesSkipped,
      profilesFailed: 0,
      embeddingProvider: "none",
      embeddingModel: "none",
      embeddingDimensions: 0,
      providerLimitReached: false,
      cacheHits: 0,
      perProfile,
      warnings: ["Embedding provider not configured; using LLM classification fallback."],
      error: null,
    };
  }

  /**
   * Generate target-category embeddings using the embedding service.
   */
  private async generateTargetEmbeddings(
    targetCategories: Array<{
      id: string;
      label: string;
      description: string;
      semanticDocument: string;
    }>,
    embeddingService: {
      embedDocuments: (
        documents: Array<{ commenterId: string; content: string; inputHash: string }>,
        expectedDimensions: number,
      ) => Promise<{
        results: Array<{
          commenterId: string;
          vector: number[];
          dimensions: number;
          modelId: string;
          provider: string;
          inputHash: string;
          latencyMs: number;
          tokensUsed: number | null;
          error: { code: string; message: string } | null;
        }>;
        cacheHits: number;
        providerLimitReached: boolean;
      }>;
    },
    expectedDimensions: number,
  ): Promise<Map<string, number[]>> {
    const embeddings = new Map<string, number[]>();

    const documents = targetCategories.map((cat) => ({
      commenterId: `target:${cat.id}`,
      content: cat.semanticDocument,
      inputHash: this.computeProfileHash(`target:${cat.id}`, cat.semanticDocument),
    }));

    const result = await embeddingService.embedDocuments(documents, expectedDimensions);

    for (const embedding of result.results) {
      if (!embedding.error && embedding.vector.length > 0) {
        embeddings.set(embedding.commenterId.replace("target:", ""), embedding.vector);
      }
    }

    return embeddings;
  }

  /**
   * Builds semantic content string from a profile.
   */
  private buildSemanticContent(profile: CommenterProfile): string {
    const parts: string[] = [];

    if (profile.currentRole) parts.push(`Role: ${profile.currentRole}`);
    if (profile.organization) parts.push(`Organisation: ${profile.organization}`);
    if (profile.location) parts.push(`Location: ${profile.location}`);
    if (profile.headline) parts.push(`Headline: ${profile.headline}`);

    return parts.join("\n");
  }

  /**
   * Computes a hash for a profile's content for caching.
   */
  private computeProfileHash(commenterId: string, content: string): string {
    return createHash("sha256").update(`${commenterId}:${content}`).digest("hex");
  }

  /**
   * Combines embedding similarity signals with LLM classification signals.
   * Preserves each signal separately; flags conflicts for evidence review.
   */
  private combineSignals(
    embeddingSimilarities: Array<{
      categoryId: string;
      categoryLabel: string;
      similarity: number;
      evidence: string[];
      source: string;
    }>,
    assessment: ProfileAssessment | null,
  ): {
    similarities: CategorySimilarity[];
    maxSimilarity: number;
    bestMatchCategory: string | null;
    warnings: string[];
  } {
    const similarities: CategorySimilarity[] = [];
    const warnings: string[] = [];

    // Start with embedding similarities
    for (const sim of embeddingSimilarities) {
      similarities.push({
        categoryId: sim.categoryId,
        categoryLabel: sim.categoryLabel,
        similarity: sim.similarity,
        evidence: sim.evidence,
        source: sim.source === "llm" ? "llm" : "embedding",
      });
    }

    // Add LLM-based similarities for indicators not covered by embeddings
    if (assessment) {
      const llmIndicatorMap: Record<string, string> = {
        education_consultant: "education_consultant",
        former_principal: "former_principal",
        school_director: "school_director",
        school_owner: "school_owner",
        trustee: "trustee",
        education_entrepreneur: "education_entrepreneur",
        school_network_professional: "school_network_professional",
        multi_school_experience: "multi_school_experience",
        school_decision_maker_relationships: "school_decision_maker_relationships",
      };

      for (const indicator of assessment.indicators) {
        const categoryId = llmIndicatorMap[indicator] ?? indicator;
        const existing = similarities.find((s) => s.categoryId === categoryId);

        if (!existing) {
          const llmConfidence =
            assessment.confidence === "high" ? 0.8 : assessment.confidence === "medium" ? 0.6 : 0.4;
          similarities.push({
            categoryId,
            categoryLabel: categoryId,
            similarity: llmConfidence,
            evidence: assessment.evidence.filter((e) => e.field === indicator).map((e) => e.quote),
            source: "llm",
          });
        } else {
          // Both signals exist - check for conflict
          const llmConfidence =
            assessment.confidence === "high" ? 0.8 : assessment.confidence === "medium" ? 0.6 : 0.4;
          const difference = Math.abs(existing.similarity - llmConfidence);

          if (difference > CONFLICT_THRESHOLD) {
            warnings.push(
              `Signal conflict for ${categoryId}: embedding=${existing.similarity.toFixed(2)}, LLM=${llmConfidence.toFixed(2)}. Flagged for evidence review.`,
            );
            existing.source = "hybrid";
          }
        }
      }
    }

    // Find best match
    let maxSimilarity = 0;
    let bestMatchCategory: string | null = null;

    for (const sim of similarities) {
      if (sim.similarity > maxSimilarity) {
        maxSimilarity = sim.similarity;
        bestMatchCategory = sim.categoryId;
      }
    }

    // Flag weak similarity
    if (maxSimilarity > 0 && maxSimilarity < SIMILARITY_THRESHOLD) {
      warnings.push(
        `Best match similarity ${maxSimilarity.toFixed(2)} is below threshold ${SIMILARITY_THRESHOLD}.`,
      );
    }

    return { similarities, maxSimilarity, bestMatchCategory, warnings };
  }
}
