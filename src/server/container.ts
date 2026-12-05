import type { AppConfig } from "./config/env";
import type { Clock, Logger, SupabaseGateway } from "./domain/interfaces/services";
import {
  NoopSupabaseGateway,
  SupabaseRestGateway,
} from "./repositories/supabase/supabase-rest.gateway";
import { createRepositories, type Repositories } from "./repositories/supabase";
import { AcquisitionService } from "./services/acquisition.service";
import { CommenterExtractionService } from "./services/commenter-extraction.service";
import { ProfileEnrichmentService } from "./services/profile-enrichment.service";
import { ProfileAnalysisService } from "./services/profile-analysis.service";
import { PostDiscoveryService } from "./services/post-discovery.service";
import { NormalisationService } from "./services/normalisation.service";
import { SemanticDocumentBuilder } from "./services/semantic-document-builder";
import { TargetCategoryRegistry } from "./services/target-category-registry";
import { EmbeddingService } from "./services/embedding.service";
import { HybridSemanticEvaluationService } from "./services/hybrid-semantic-evaluation.service";
import { RankingService } from "./services/ranking-service";
import { RelevanceScoringService } from "./services/relevance-scoring-service";
import { ExportService } from "./services/export-service";
import { DemoProviderAdapter } from "./providers/demo-provider.adapter";
import { ManualUrlsAdapter } from "./providers/manual-urls.adapter";
import { UploadProviderAdapter } from "./providers/upload-provider.adapter";
import { LicensedProviderAdapter } from "./providers/licensed-provider.adapter";
import { GroqLlmAdapter } from "./providers/groq-llm.adapter";
import { NvidiaLlmAdapter } from "./providers/nvidia-llm.adapter";
import { createEmbeddingProvider, NoopEmbeddingProvider } from "./providers/embedding-provider";
import { HealthService } from "./services/health.service";
import { SourceRegistryService } from "./services/source-registry.service";
import { LangSmithTracer } from "./services/langsmith-tracer";
import { SystemClock } from "./utils/clock";
import { JsonLogger } from "./utils/logger";

export interface AppContainer {
  readonly config: AppConfig;
  readonly logger: Logger;
  readonly clock: Clock;
  readonly supabase: SupabaseGateway;
  readonly repositories: Repositories;
  readonly acquisition: AcquisitionService;
  readonly commenterExtraction: CommenterExtractionService;
  readonly profileEnrichment: ProfileEnrichmentService;
  readonly profileAnalysis: ProfileAnalysisService;
  readonly semanticEvaluation: HybridSemanticEvaluationService;
  readonly relevanceScoring: RelevanceScoringService;
  readonly ranking: RankingService;
  readonly exportService: ExportService;
  readonly postDiscovery: PostDiscoveryService;
  readonly normalisation: NormalisationService;
  readonly health: HealthService;
  readonly sources: SourceRegistryService;
}

export interface ContainerOverrides {
  logger?: Logger;
  clock?: Clock;
  supabase?: SupabaseGateway;
}

/**
 * Composition root. Application code receives this container by constructor
 * or route factory; it never constructs infrastructure directly.
 */
export function createContainer(
  config: AppConfig,
  overrides: ContainerOverrides = {},
): AppContainer {
  const logger =
    overrides.logger ??
    new JsonLogger({
      service: "edxso-api",
      environment: config.appEnv,
      version: config.appVersion,
    });

  const clock = overrides.clock ?? new SystemClock();

  const supabase =
    overrides.supabase ??
    (config.supabase
      ? new SupabaseRestGateway(config.supabase, {
          timeoutMs: config.requestTimeoutMs,
        })
      : new NoopSupabaseGateway());

  const repositories = createRepositories(supabase);

  // Instantiate providers
  const demoProvider = new DemoProviderAdapter();
  const manualUrlsProvider = new ManualUrlsAdapter();
  const uploadProvider = new UploadProviderAdapter();
  const licensedProvider = new LicensedProviderAdapter(config.providers.licensed ?? null);

  const normalisation = new NormalisationService();

  // Instantiate acquisition service with all providers
  const acquisition = new AcquisitionService(
    config,
    supabase,
    {
      discoveryRuns: repositories.discoveryRuns,
      discoveredPosts: repositories.discoveredPosts,
      commenterProfiles: repositories.commenterProfiles,
      postCommenterRelationships: repositories.postCommenterRelationships,
      profileAnalyses: repositories.profileAnalyses,
      relevanceScores: repositories.relevanceScores,
      dataSources: repositories.dataSources,
    },
    normalisation,
    [demoProvider, manualUrlsProvider, uploadProvider, licensedProvider],
  );

  // Instantiate commenter extraction service with commenter-capable providers
  const commenterExtraction = new CommenterExtractionService(
    config,
    supabase,
    {
      discoveryRuns: repositories.discoveryRuns,
      discoveredPosts: repositories.discoveredPosts,
      commenterProfiles: repositories.commenterProfiles,
      postCommenterRelationships: repositories.postCommenterRelationships,
    },
    normalisation,
    [demoProvider, manualUrlsProvider, uploadProvider, licensedProvider],
  );

  // Instantiate profile enrichment service with enrichment-capable providers
  const profileEnrichment = new ProfileEnrichmentService(
    config,
    supabase,
    {
      discoveryRuns: repositories.discoveryRuns,
      discoveredPosts: repositories.discoveredPosts,
      commenterProfiles: repositories.commenterProfiles,
    },
    normalisation,
    [demoProvider],
  );

  // Instantiate LLM providers for AI analysis
  const tracer = new LangSmithTracer({
    endpoint: config.langsmith.endpoint,
    apiKey: config.langsmith.apiKey,
    projectName: config.langsmith.projectName,
  });

  const groqLlm = new GroqLlmAdapter(config.ai.groq, tracer);
  const nvidiaLlm = new NvidiaLlmAdapter(config.ai.nvidia, tracer);
  const embeddingProvider = createEmbeddingProvider(
    config.ai.embedding.enabled,
    config.ai.embedding.providerId,
    config.ai.embedding.modelId,
    config.ai.embedding.baseUrl,
    config.ai.embedding.dimensions,
    config.ai.embedding.apiKey,
    tracer,
  );

  // Instantiate profile analysis service with LLM and embedding providers
  const profileAnalysis = new ProfileAnalysisService(
    config,
    supabase,
    {
      discoveryRuns: repositories.discoveryRuns,
      commenterProfiles: repositories.commenterProfiles,
      postCommenterRelationships: repositories.postCommenterRelationships,
      discoveredPosts: repositories.discoveredPosts,
      profileAnalyses: repositories.profileAnalyses,
    },
    [groqLlm, nvidiaLlm],
    embeddingProvider,
    {
      maxConcurrency: 3,
      timeoutMs: config.requestTimeoutMs,
      maxRetries: 3,
      cacheEnabled: true,
      promptVersion: "v1",
      tracer,
    },
  );

  // Instantiate semantic evaluation service with embedding provider
  const semanticDocumentBuilder = new SemanticDocumentBuilder();
  const targetCategoryRegistry = new TargetCategoryRegistry();
  const embeddingService = new EmbeddingService(supabase, embeddingProvider, {
    maxConcurrency: 3,
    timeoutMs: config.requestTimeoutMs,
    maxRetries: 3,
    cacheEnabled: true,
    tracer,
  });
  const semanticEvaluation = new HybridSemanticEvaluationService(
    supabase,
    {
      discoveryRuns: repositories.discoveryRuns,
      commenterProfiles: repositories.commenterProfiles,
      profileAnalyses: repositories.profileAnalyses,
    },
    {
      maxConcurrency: 3,
      timeoutMs: config.requestTimeoutMs,
      tracer,
    },
  );

  // Instantiate relevance scoring service
  const relevanceScoring = new RelevanceScoringService(
    config,
    supabase,
    {
      discoveryRuns: repositories.discoveryRuns,
      commenterProfiles: repositories.commenterProfiles,
      profileAnalyses: repositories.profileAnalyses,
      relevanceScores: repositories.relevanceScores,
    },
    {
      version: "v1",
      name: "default-school-ecosystem-ranking",
      description: "Weighted scoring model for EDXSO school-network outreach relevance.",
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
    },
    {
      maxConcurrency: 3,
      timeoutMs: config.requestTimeoutMs,
      tracer,
    },
  );

  // Instantiate ranking service
  const ranking = new RankingService({
    commenterProfiles: repositories.commenterProfiles,
    postCommenterRelationships: repositories.postCommenterRelationships,
    discoveredPosts: repositories.discoveredPosts,
  });

  // Instantiate export service
  const exportService = new ExportService(supabase, clock, {
    discoveryRuns: repositories.discoveryRuns,
    commenterProfiles: repositories.commenterProfiles,
    discoveredPosts: repositories.discoveredPosts,
    postCommenterRelationships: repositories.postCommenterRelationships,
    profileAnalyses: repositories.profileAnalyses,
    relevanceScores: repositories.relevanceScores,
    exportRecords: repositories.exportRecords,
  });

  // Instantiate post discovery service with search providers only
  const postDiscovery = new PostDiscoveryService(
    config,
    supabase,
    {
      discoveryRuns: repositories.discoveryRuns,
      discoveredPosts: repositories.discoveredPosts,
    },
    normalisation,
    [demoProvider, manualUrlsProvider, uploadProvider, licensedProvider],
  );

  return {
    config,
    logger,
    clock,
    supabase,
    repositories,
    acquisition,
    commenterExtraction,
    profileEnrichment,
    profileAnalysis,
    semanticEvaluation,
    relevanceScoring,
    ranking,
    exportService,
    postDiscovery,
    normalisation,
    health: new HealthService(config, supabase, clock),
    sources: new SourceRegistryService(config),
  };
}
