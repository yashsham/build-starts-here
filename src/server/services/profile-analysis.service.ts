/**
 * AI Profile Analysis Service — Prompt 09.
 *
 * Analyses each commenter profile to determine professional relevance to
 * EDXSO's school education ecosystem using structured, evidence-grounded
 * LLM classification.
 *
 * Pipeline per commenter:
 *  1. Retrieve the normalised professional profile
 *  2. Retrieve available source evidence and associated posts
 *  3. Prepare a compact, structured analysis input
 *  4. Evaluate professional context against target categories
 *  5. Identify supported school-ecosystem indicators
 *  6. Assess multi-school experience and decision-maker relationships
 *  7. Generate a concise relevance explanation
 *  8. Attach supporting evidence references
 *  9. Validate the structured AI response
 * 10. Persist the analysis and provider metadata
 *
 * Caching: Analysis is cached using a versioned input fingerprint. Cache is
 * invalidated when relevant profile evidence changes (input hash changes).
 *
 * Compliance: no keyword-only classification, no fabricated professional
 * claims, no unsupported model assumptions, no exposed credentials, no
 * unnecessary LLM calls, preserve source evidence and provenance, clearly
 * distinguish LLM classification from embedding similarity.
 */

import type { AppConfig } from "../config/env";
import type { CommenterProfile, ProfileAnalysis } from "../domain/entities";
import type {
  AnalysisRunStatus,
  AnalysisInput,
  AggregatedAnalysisResult,
  ProfileAnalysisResult,
  RelevanceCategory,
  ILlmProvider,
  IEmbeddingProvider,
  CachedAnalysis,
} from "../domain/value-objects/ai-analysis";
import type {
  CommenterProfileRepository,
  DiscoveryRunRepository,
  ProfileAnalysisRepository,
  PostCommenterRelationshipRepository,
  DiscoveredPostRepository,
} from "../domain/interfaces/repositories";
import type { SupabaseGateway } from "../domain/interfaces/services";
import { ConfigurationError, DependencyError, ValidationError } from "../utils/errors";
import { withTimeout } from "../utils/retry";
import { mapWithConcurrency } from "../utils/concurrency";
import { SystemClock } from "../utils/clock";
import { getPrompt, getCurrentPromptVersion } from "./analysis-prompts";
import { validateStructuredOutput, SCHOOL_ECOSYSTEM_INDICATORS } from "./analysis-schema";
import { buildCommenterProvenance, sourceIdToKind } from "../utils/commenter-identity";
import { createHash } from "node:crypto";
import { logAiOperation } from "../utils/loggers";
import type { LangSmithTracer } from "./langsmith-tracer";

const MAX_ANALYSIS_CONCURRENCY = 3;
const PROVIDER_TIMEOUT_MS = 30000;
const STALENESS_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours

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

export class ProfileAnalysisService {
  private readonly config: AppConfig;
  private readonly supabase: SupabaseGateway;
  private readonly clock: SystemClock;
  private readonly discoveryRunRepository: DiscoveryRunRepository;
  private readonly commenterProfileRepository: CommenterProfileRepository;
  private readonly relationshipRepository: PostCommenterRelationshipRepository;
  private readonly discoveredPostRepository: DiscoveredPostRepository;
  private readonly profileAnalysisRepository: ProfileAnalysisRepository;

  private readonly llmProviders: Map<string, ILlmProvider>;
  private readonly embeddingProvider: IEmbeddingProvider | null;

  private readonly maxConcurrency: number;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly cacheEnabled: boolean;
  private readonly promptVersion: string;
  private readonly tracer: LangSmithTracer | null;

  // In-memory cache keyed by input hash
  private readonly analysisCache: Map<string, CachedAnalysis>;

  constructor(
    config: AppConfig,
    supabase: SupabaseGateway,
    repositories: {
      discoveryRuns: DiscoveryRunRepository;
      commenterProfiles: CommenterProfileRepository;
      postCommenterRelationships: PostCommenterRelationshipRepository;
      discoveredPosts: DiscoveredPostRepository;
      profileAnalyses: ProfileAnalysisRepository;
    },
    llmProviders: Iterable<ILlmProvider> = [],
    embeddingProvider: IEmbeddingProvider | null = null,
    options: {
      maxConcurrency?: number;
      timeoutMs?: number;
      maxRetries?: number;
      cacheEnabled?: boolean;
      promptVersion?: string;
      tracer?: LangSmithTracer | null;
    } = {},
  ) {
    this.config = config;
    this.supabase = supabase;
    this.clock = new SystemClock();
    this.discoveryRunRepository = repositories.discoveryRuns;
    this.commenterProfileRepository = repositories.commenterProfiles;
    this.relationshipRepository = repositories.postCommenterRelationships;
    this.discoveredPostRepository = repositories.discoveredPosts;
    this.profileAnalysisRepository = repositories.profileAnalyses;

    this.llmProviders = new Map();
    for (const provider of llmProviders) {
      this.llmProviders.set(provider.id, provider);
    }
    this.embeddingProvider = embeddingProvider;

    this.maxConcurrency = options.maxConcurrency ?? MAX_ANALYSIS_CONCURRENCY;
    this.timeoutMs = options.timeoutMs ?? PROVIDER_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? 3;
    this.cacheEnabled = options.cacheEnabled ?? true;
    this.promptVersion = options.promptVersion ?? getCurrentPromptVersion();
    this.tracer = options.tracer ?? null;

    this.analysisCache = new Map();
  }

  /** Get a registered LLM provider by ID. */
  getLlmProvider(id: string): ILlmProvider | undefined {
    return this.llmProviders.get(id);
  }

  /** Get the embedding provider (may be null/no-op). */
  getEmbeddingProvider(): IEmbeddingProvider | null {
    return this.embeddingProvider;
  }

  /**
   * Analyse all commenter profiles for a discovery run.
   *
   * Steps:
   *  1. Retrieve commenter profiles for the run
   *  2. Check existing analyses; skip completed and fresh analyses
   *  3. For each profile needing analysis, prepare structured input
   *  4. Check cache (input fingerprint) before calling LLM
   *  5. Call LLM provider (Groq primary, NVIDIA NIM fallback)
   *  6. Validate structured output
   *  7. Persist analysis results
   *  8. Return aggregated results
   */
  async analyseProfilesForRun(
    workspaceId: string,
    runId: string,
    sourceId: string,
    sourceKind: string,
    providerId: string | null,
  ): Promise<AggregatedAnalysisResult> {
    const startedAt = nowIso();

    const existingRun = await this.discoveryRunRepository.findById(runId);
    if (!existingRun) {
      throw new DependencyError(`Discovery run "${runId}" not found.`);
    }

    // Step 1: Retrieve commenter profiles for the run (full pagination).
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
      return this.buildAggregatedResult(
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
        0,
        false,
        [],
        [],
        null,
      );
    }

    // Step 2: Check existing analyses; skip completed and fresh analyses.
    const profilesNeedingAnalysis: CommenterProfile[] = [];
    let analysesSkipped = 0;
    const cacheHits = 0;

    for (const profile of profiles) {
      const existingAnalysis = await this.profileAnalysisRepository.findByRunAndCommenter(
        runId,
        profile.id,
      );

      if (
        existingAnalysis &&
        existingAnalysis.status === "completed" &&
        !isStale(existingAnalysis.completedAt)
      ) {
        analysesSkipped += 1;
        continue;
      }

      profilesNeedingAnalysis.push(profile);
    }

    // Step 3-10: Analyse profiles needing analysis.
    const perProfile: ProfileAnalysisResult[] = [];
    let analysesCompleted = 0;
    let analysesFailed = 0;
    let providerLimitReached = false;
    const warnings: string[] = [];

    const analysisResults = await mapWithConcurrency(
      profilesNeedingAnalysis,
      this.maxConcurrency,
      async (profile) =>
        this.analyseSingleProfile(profile, runId, workspaceId, sourceId, sourceKind, providerId),
    );
    for (const result of analysisResults) {
      if (result.error) {
        analysesFailed += 1;
        warnings.push(...result.warnings);
        perProfile.push(result);
        continue;
      }

      // Persist the analysis
      try {
        const analysis: ProfileAnalysis = {
          id: crypto.randomUUID(),
          runId,
          commenterId: result.commenterId,
          status:
            result.status === "running" || result.status === "partial"
              ? "completed"
              : result.status,
          model: result.model,
          inputHash: result.inputHash,
          assessment: result.assessment,
          error: result.error,
          createdAt: startedAt,
          completedAt: nowIso(),
        };

        await this.profileAnalysisRepository.save(analysis);

        // Cache the analysis result
        if (this.cacheEnabled && result.assessment && result.model) {
          this.analysisCache.set(result.inputHash, {
            inputHash: result.inputHash,
            promptVersion: this.promptVersion,
            assessment: result.assessment,
            model: {
              provider: result.model.provider,
              modelId: result.model.modelId,
              promptVersion: result.model.promptVersion,
            },
            createdAt: startedAt,
          });
        }

        analysesCompleted += 1;
        perProfile.push(result);
      } catch (error) {
        analysesFailed += 1;
        warnings.push(
          `Analysis persistence failed for ${result.commenterId}: ${error instanceof Error ? error.message : String(error)}`,
        );
        perProfile.push(result);
      }
    }

    // Check if any provider indicated limits
    const anyPartial = perProfile.some((r) => r.status === "partial" || r.status === "failed");
    if (anyPartial) providerLimitReached = true;

    // Determine overall status
    const completedAt = nowIso();
    const hasAnyFailure = analysesFailed > 0;
    const allSkipped = analysesSkipped === profiles.length;
    const overallStatus: AnalysisRunStatus = allSkipped
      ? "completed"
      : hasAnyFailure
        ? "partial"
        : "completed";

    return this.buildAggregatedResult(
      runId,
      workspaceId,
      sourceId,
      overallStatus,
      startedAt,
      completedAt,
      profiles.length,
      analysesCompleted,
      analysesSkipped,
      analysesFailed,
      cacheHits,
      providerLimitReached,
      perProfile,
      warnings,
      null,
    );
  }

  /**
   * Analyse a single commenter profile.
   *
   * Wraps the analysis in a LangSmith parent run (`profile_analysis`) so the
   * provider-level runs emitted by the adapters are nested underneath it.
   */
  private async analyseSingleProfile(
    profile: CommenterProfile,
    runId: string,
    workspaceId: string,
    sourceId: string,
    sourceKind: string,
    providerId: string | null,
  ): Promise<ProfileAnalysisResult> {
    const parentRunId = crypto.randomUUID();
    const startedAtMs = Date.now();

    const result = await this.analyseSingleProfileInternal(
      profile,
      runId,
      workspaceId,
      sourceId,
      sourceKind,
      providerId,
      parentRunId,
    );

    if (this.tracer?.enabled) {
      await this.tracer.recordRun({
        id: parentRunId,
        name: "profile_analysis",
        runType: "chain",
        inputs: {
          runId,
          profileId: profile.id,
          promptVersion: this.promptVersion,
        },
        outputs: {
          status: result.status,
          relevanceCategory: result.assessment?.confidence ?? null,
          confidence: result.assessment?.confidence ?? null,
          provider: result.model?.provider ?? null,
          modelId: result.model?.modelId ?? null,
          latencyMs: result.latencyMs,
          errorCode: result.error?.code ?? null,
        },
        startTime: startedAtMs,
        endTime: Date.now(),
        error: result.error ? new Error(result.error.message) : null,
        tags: ["profile_analysis"],
        metadata: { runId, profileId: profile.id },
      });
    }

    return result;
  }

  /**
   * Analyse a single commenter profile.
   */
  private async analyseSingleProfileInternal(
    profile: CommenterProfile,
    runId: string,
    workspaceId: string,
    sourceId: string,
    sourceKind: string,
    providerId: string | null,
    parentRunId: string,
  ): Promise<ProfileAnalysisResult> {
    // Check cache first
    const input = this.buildAnalysisInput(profile, runId, sourceId, sourceKind, providerId);
    const inputHash = this.computeInputHash(input);

    if (this.cacheEnabled) {
      const cached = this.analysisCache.get(inputHash);
      if (cached && cached.promptVersion === this.promptVersion) {
        logAiOperation("cache", this.promptVersion, "profile_analysis", 0, 0, 0, true, undefined, {
          cache: true,
          cacheHit: true,
          runId,
        });
        return {
          commenterId: profile.id,
          status: "completed",
          assessment: cached.assessment,
          model: cached.model,
          inputHash,
          tokensUsed: { input: null, output: null },
          latencyMs: 0,
          error: null,
          warnings: ["Served from cache."],
        };
      }
      if (cached) {
        logAiOperation("cache", this.promptVersion, "profile_analysis", 0, 0, 0, false, undefined, {
          cache: true,
          cacheHit: false,
          runId,
          reason: "prompt_version_mismatch",
        });
      }
    }

    // Check for existing analysis in DB (may have been persisted by another process)
    const existingDbAnalysis = await this.profileAnalysisRepository.findByRunAndCommenter(
      runId,
      profile.id,
    );
    if (
      existingDbAnalysis &&
      existingDbAnalysis.status === "completed" &&
      !isStale(existingDbAnalysis.completedAt)
    ) {
      return {
        commenterId: profile.id,
        status: "completed",
        assessment: existingDbAnalysis.assessment ?? null,
        model: existingDbAnalysis.model
          ? {
              provider: existingDbAnalysis.model
                .provider as import("../domain/value-objects/ai-analysis").LlmProviderId,
              modelId: existingDbAnalysis.model.modelId,
              promptVersion: existingDbAnalysis.model.promptVersion,
            }
          : null,
        inputHash: existingDbAnalysis.inputHash,
        tokensUsed: { input: null, output: null },
        latencyMs: 0,
        error: null,
        warnings: ["Served from existing database record."],
      };
    }

    // Select LLM provider: Groq primary, NVIDIA NIM fallback
    const primaryProvider = this.llmProviders.get("groq");
    const fallbackProvider = this.llmProviders.get("nvidia");

    let llmResult: {
      text: string;
      provider: string;
      modelId: string;
      usage: { inputTokens: number | null; outputTokens: number | null };
      latencyMs: number;
    } | null = null;
    let lastError: Error | null = null;
    let usedProvider: string | null = null;
    let usedModelId: string | null = null;

    // Try primary provider
    if (primaryProvider && primaryProvider.enabled) {
      const startTime = Date.now();
      try {
        const prompt = getPrompt(this.promptVersion);
        const result = await primaryProvider.complete(
          {
            systemPrompt: prompt.systemPrompt,
            userPrompt: prompt.userPromptTemplate(input),
            responseFormat: "json",
            temperature: 0.1,
            maxTokens: 1000,
          },
          { requestId: runId, parentRunId, tracer: this.tracer },
        );
        llmResult = {
          text: result.text,
          provider: result.provider,
          modelId: result.modelId,
          usage: result.usage,
          latencyMs: result.latencyMs,
        };
        usedProvider = result.provider;
        usedModelId = result.modelId;

        const latencyMs = Date.now() - startTime;
        const inputTokens = llmResult.usage?.inputTokens ?? 0;
        const outputTokens = llmResult.usage?.outputTokens ?? 0;
        logAiOperation(
          "groq",
          usedModelId || this.config.ai.groq.model,
          "profile_analysis",
          latencyMs,
          inputTokens,
          outputTokens,
          true,
          undefined,
          { runId, profileId: profile.id },
        );
      } catch (error) {
        const latencyMs = Date.now() - startTime;
        logAiOperation(
          "groq",
          this.config.ai.groq.model,
          "profile_analysis",
          latencyMs,
          0,
          0,
          false,
          error instanceof Error ? error : new Error(String(error)),
          { runId, profileId: profile.id, fallback: false },
        );
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }

    // Try fallback provider if primary failed
    if (
      !llmResult &&
      fallbackProvider &&
      fallbackProvider.enabled &&
      fallbackProvider.id !== "groq"
    ) {
      const startTime = Date.now();
      try {
        const prompt = getPrompt(this.promptVersion);
        const result = await fallbackProvider.complete(
          {
            systemPrompt: prompt.systemPrompt,
            userPrompt: prompt.userPromptTemplate(input),
            responseFormat: "json",
            temperature: 0.1,
            maxTokens: 1000,
          },
          { requestId: runId, parentRunId, tracer: this.tracer },
        );
        llmResult = {
          text: result.text,
          provider: result.provider,
          modelId: result.modelId,
          usage: result.usage,
          latencyMs: result.latencyMs,
        };
        usedProvider = result.provider;
        usedModelId = result.modelId;

        const latencyMs = Date.now() - startTime;
        const inputTokens = llmResult.usage?.inputTokens ?? 0;
        const outputTokens = llmResult.usage?.outputTokens ?? 0;
        logAiOperation(
          "nvidia",
          usedModelId || this.config.ai.nvidia.model,
          "profile_analysis",
          latencyMs,
          inputTokens,
          outputTokens,
          true,
          undefined,
          { runId, profileId: profile.id, fallback: true },
        );
      } catch (error) {
        const latencyMs = Date.now() - startTime;
        logAiOperation(
          "nvidia",
          this.config.ai.nvidia.model,
          "profile_analysis",
          latencyMs,
          0,
          0,
          false,
          error instanceof Error ? error : new Error(String(error)),
          { runId, profileId: profile.id, fallback: true },
        );
        const fallbackError = error instanceof Error ? error : new Error(String(error));
        lastError = lastError ?? fallbackError;
      }
    }

    // If no LLM result, return failed
    if (!llmResult) {
      return {
        commenterId: profile.id,
        status: "failed",
        assessment: null,
        model: null,
        inputHash,
        tokensUsed: { input: null, output: null },
        latencyMs: 0,
        error: {
          code: "LLM_PROVIDER_ERROR",
          message: lastError
            ? `All LLM providers failed. Last error: ${lastError.message}`
            : "No LLM provider available.",
        },
        warnings: [],
      };
    }

    // Validate structured output
    let validatedOutput: ReturnType<typeof validateStructuredOutput>;
    const validationStart = Date.now();
    try {
      validatedOutput = validateStructuredOutput(llmResult.text);
    } catch (error) {
      const latencyMs = Date.now() - validationStart;
      logAiOperation(
        usedProvider || "groq",
        usedModelId || this.config.ai.groq.model,
        "structured_output_validation",
        latencyMs,
        llmResult.usage?.inputTokens ?? 0,
        llmResult.usage?.outputTokens ?? 0,
        false,
        error instanceof Error ? error : new Error(String(error)),
        { runId, profileId: profile.id },
      );
      return {
        commenterId: profile.id,
        status: "failed",
        assessment: null,
        model: null,
        inputHash,
        tokensUsed: { input: llmResult.usage.inputTokens, output: llmResult.usage.outputTokens },
        latencyMs: llmResult.latencyMs,
        error: {
          code: "INVALID_STRUCTURED_OUTPUT",
          message: error instanceof Error ? error.message : "Structured output validation failed.",
        },
        warnings: [],
      };
    }
    const validationLatencyMs = Date.now() - validationStart;
    logAiOperation(
      usedProvider || "groq",
      usedModelId || this.config.ai.groq.model,
      "structured_output_validation",
      validationLatencyMs,
      llmResult.usage?.inputTokens ?? 0,
      llmResult.usage?.outputTokens ?? 0,
      true,
      undefined,
      { runId, profileId: profile.id },
    );

    // Convert validated output to ProfileAssessment
    const assessment: import("../domain/entities/profile-analysis").ProfileAssessment = {
      schoolEcosystemRelevant:
        validatedOutput.relevanceCategory === "high" ||
        validatedOutput.relevanceCategory === "medium",
      decisionAuthority: Math.round(validatedOutput.multiSchoolExperience.confidence * 100),
      schoolEcosystemRelevance: Math.round(
        (validatedOutput.indicators.filter((i) => i.detected).length /
          validatedOutput.indicators.length) *
          100,
      ),
      confidence:
        validatedOutput.relevanceCategory === "high"
          ? "high"
          : validatedOutput.relevanceCategory === "medium"
            ? "medium"
            : "low",
      indicators: validatedOutput.indicators.map((i) => i.category),
      rationale: validatedOutput.explanation,
      evidence: validatedOutput.indicators
        .filter((i) => i.detected)
        .flatMap((i) => i.evidence.map((e) => ({ field: i.category, quote: e, sourceUrl: null }))),
    };

    return {
      commenterId: profile.id,
      status: "completed",
      assessment,
      model: {
        provider: usedProvider as import("../domain/value-objects/ai-analysis").LlmProviderId,
        modelId: usedModelId!,
        promptVersion: this.promptVersion,
      },
      inputHash,
      tokensUsed: { input: llmResult.usage.inputTokens, output: llmResult.usage.outputTokens },
      latencyMs: llmResult.latencyMs,
      error: null,
      warnings: [],
    };
  }

  /**
   * Build the analysis input from a commenter profile.
   */
  private buildAnalysisInput(
    profile: CommenterProfile,
    runId: string,
    sourceId: string,
    sourceKind: string,
    providerId: string | null,
  ): AnalysisInput {
    // Collect school ecosystem evidence from the profile
    const schoolEcosystemEvidence: AnalysisInput["schoolEcosystemEvidence"] = [];

    const textFields = [
      { field: "currentRole", value: profile.currentRole },
      { field: "organization", value: profile.organization },
      { field: "headline", value: profile.headline },
    ];

    for (const { field, value } of textFields) {
      if (!value) continue;
      const lower = value.toLowerCase();
      const matchedIndicator = SCHOOL_ECOSYSTEM_INDICATORS.find((indicator) => {
        const keywords = this.getKeywordsForIndicator(indicator);
        return keywords.some((k) => lower.includes(k));
      });
      if (matchedIndicator) {
        schoolEcosystemEvidence.push({
          indicator:
            matchedIndicator as import("../domain/value-objects/ai-analysis").SchoolEcosystemIndicator,
          evidenceSnippet: value,
          sourceUrl: profile.canonicalProfileUrl ?? null,
          sourceReference: `profile:${profile.id}:field:${field}`,
        });
      }
    }

    const missingFields: string[] = [];
    if (!profile.displayName) missingFields.push("displayName");
    if (!profile.canonicalProfileUrl) missingFields.push("canonicalProfileUrl");
    if (!profile.currentRole) missingFields.push("currentRole");
    if (!profile.organization) missingFields.push("organization");
    if (!profile.location) missingFields.push("location");

    const totalWeight = {
      displayName: 20,
      canonicalProfileUrl: 20,
      currentRole: 20,
      organization: 20,
      location: 20,
    };
    const availableWeight = Object.entries(totalWeight).reduce((sum, [field, weight]) => {
      return sum + (missingFields.includes(field) ? 0 : weight);
    }, 0);
    const totalWeightSum = Object.values(totalWeight).reduce((sum, w) => sum + w, 0);
    const percentage =
      totalWeightSum > 0 ? Math.round((availableWeight / totalWeightSum) * 100) : 0;

    return {
      commenterId: profile.id,
      profileUrl: profile.canonicalProfileUrl,
      displayName: profile.displayName,
      currentRole: profile.currentRole,
      organization: profile.organization,
      location: profile.location,
      headline: profile.headline,
      professionalBackground: null,
      schoolEcosystemEvidence,
      completenessPercentage: percentage,
      missingFields,
      sourceReference: `run:${runId}:profile:${profile.id}`,
    };
  }

  /**
   * Get keywords for a school ecosystem indicator (evidence collection only, not classification).
   */
  private getKeywordsForIndicator(indicator: string): string[] {
    const keywordMap: Record<string, string[]> = {
      education_consultant: ["consultant", "advisor"],
      former_principal: ["former principal", "ex-principal"],
      school_director: ["school director"],
      school_owner: ["school owner"],
      trustee: ["trustee"],
      education_entrepreneur: ["entrepreneur", "founder"],
      school_network_professional: ["academy trust", "school network"],
      multi_school_experience: ["multiple schools", "several schools"],
      school_decision_maker_relationships: ["school decision maker", "headteacher"],
    };
    return keywordMap[indicator] ?? [];
  }

  /**
   * Compute a versioned input fingerprint for caching.
   * Includes prompt version to invalidate when prompts change.
   */
  private computeInputHash(input: AnalysisInput): string {
    const payload = {
      promptVersion: this.promptVersion,
      commenterId: input.commenterId,
      displayName: input.displayName,
      currentRole: input.currentRole,
      organization: input.organization,
      location: input.location,
      headline: input.headline,
      completenessPercentage: input.completenessPercentage,
      missingFields: input.missingFields.sort(),
      schoolEcosystemEvidence: input.schoolEcosystemEvidence.map((e) => ({
        indicator: e.indicator,
        evidenceSnippet: e.evidenceSnippet,
      })),
    };
    return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  }

  private buildAggregatedResult(
    runId: string,
    workspaceId: string,
    sourceId: string,
    status: AnalysisRunStatus,
    startedAt: string,
    completedAt: string,
    totalProfiles: number,
    analysesCompleted: number,
    analysesSkipped: number,
    analysesFailed: number,
    cacheHits: number,
    providerLimitReached: boolean,
    perProfile: ProfileAnalysisResult[],
    warnings: string[],
    error: { code: string; message: string } | null,
  ): AggregatedAnalysisResult {
    return {
      runId,
      workspaceId,
      sourceId,
      status,
      startedAt,
      completedAt,
      totalProfiles,
      analysesCompleted,
      analysesSkipped,
      analysesFailed,
      cacheHits,
      providerLimitReached,
      perProfile,
      warnings,
      error,
    };
  }
}
