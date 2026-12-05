/**
 * AI Profile Analysis Engine — Prompt 09.
 *
 * Value objects for structured, evidence-grounded school-ecosystem
 * classification of commenter profiles using LLM providers.
 *
 * The analysis is separate from source facts (CommenterProfile): an analysis
 * can be re-run, versioned, or deleted without touching source facts. The
 * model must not invent professional facts; it may only classify supplied
 * text and cite evidence.
 *
 * Compliance: no keyword-only classification, no fabricated professional
 * claims, no unsupported model assumptions, no exposed credentials, no
 * unnecessary LLM calls, preserve source evidence and provenance, clearly
 * distinguish LLM classification from embedding similarity.
 */

import type {
  AnalysisConfidence,
  AnalysisEvidence,
  ProfileAssessment,
} from "../entities/profile-analysis";
import type { LangSmithTracer } from "../../services/langsmith-tracer";

/** LLM provider selection states. */
export type LlmProviderId = "groq" | "nvidia";

/** Analysis lifecycle statuses. */
export type AnalysisRunStatus = "pending" | "running" | "completed" | "partial" | "failed";

/** Relevance category for school-ecosystem fit. */
export type RelevanceCategory = "high" | "medium" | "low" | "unknown";

/** All valid relevance categories, in display order. */
export const RELEVANCE_CATEGORIES: readonly RelevanceCategory[] = [
  "high",
  "medium",
  "low",
  "unknown",
];

/** Type guard for the relevance category union. */
export function isRelevanceCategory(value: string): value is RelevanceCategory {
  return (RELEVANCE_CATEGORIES as readonly string[]).includes(value);
}

/** Individual school-ecosystem indicator classification result. */
export interface IndicatorClassification {
  category: SchoolEcosystemIndicator;
  detected: boolean;
  confidence: number; // 0.0 - 1.0
  evidence: string[];
}

/** School ecosystem indicator categories. */
export type SchoolEcosystemIndicator =
  | "education_consultant"
  | "former_principal"
  | "school_director"
  | "school_owner"
  | "trustee"
  | "education_entrepreneur"
  | "school_network_professional"
  | "multi_school_experience"
  | "school_decision_maker_relationships";

/** Structured LLM output contract (validated with Zod). */
export interface StructuredAnalysisOutput {
  profileId: string;
  professionalSummary: string;
  indicators: IndicatorClassification[];
  multiSchoolExperience: IndicatorClassification;
  decisionMakerRelationship: IndicatorClassification;
  relevanceCategory: RelevanceCategory;
  explanation: string;
  limitations: string[];
}

/** Input prepared for the LLM from an enriched profile. */
export interface AnalysisInput {
  commenterId: string;
  profileUrl: string | null;
  displayName: string | null;
  currentRole: string | null;
  organization: string | null;
  location: string | null;
  headline: string | null;
  professionalBackground: string | null;
  schoolEcosystemEvidence: Array<{
    indicator: SchoolEcosystemIndicator;
    evidenceSnippet: string;
    sourceUrl: string | null;
    sourceReference: string;
  }>;
  completenessPercentage: number;
  missingFields: string[];
  sourceReference: string;
}

/** Result of analysing a single commenter profile. */
export interface ProfileAnalysisResult {
  commenterId: string;
  status: AnalysisRunStatus;
  assessment: ProfileAssessment | null;
  model: {
    provider: LlmProviderId;
    modelId: string;
    promptVersion: string;
  } | null;
  inputHash: string;
  tokensUsed: { input: number | null; output: number | null };
  latencyMs: number;
  error: { code: string; message: string } | null;
  warnings: string[];
}

/** Aggregated result of analysing profiles across a discovery run. */
export interface AggregatedAnalysisResult {
  runId: string;
  workspaceId: string;
  sourceId: string;
  status: AnalysisRunStatus;
  startedAt: string;
  completedAt: string;
  totalProfiles: number;
  analysesCompleted: number;
  analysesSkipped: number;
  analysesFailed: number;
  cacheHits: number;
  providerLimitReached: boolean;
  perProfile: ProfileAnalysisResult[];
  warnings: string[];
  error: { code: string; message: string } | null;
}

/** Cached analysis entry keyed by input hash. */
export interface CachedAnalysis {
  inputHash: string;
  promptVersion: string;
  assessment: ProfileAssessment;
  model: {
    provider: LlmProviderId;
    modelId: string;
    promptVersion: string;
  };
  createdAt: string;
}

/** LLM completion request. */
export interface LlmAnalysisRequest {
  systemPrompt: string;
  userPrompt: string;
  responseFormat: "json";
  temperature: number;
  maxTokens: number;
}

/** Context supplied to an LLM provider call. */
export interface LlmAnalysisContext {
  requestId: string;
  signal?: AbortSignal;
  parentRunId?: string | null;
  tracer?: LangSmithTracer | null;
}

/** Context supplied to an embedding provider call. */
export interface IEmbeddingContext {
  requestId: string;
  signal?: AbortSignal;
  parentRunId?: string | null;
  tracer?: LangSmithTracer | null;
}

/** LLM completion result with usage metadata. */
export interface LlmAnalysisResult {
  text: string;
  modelId: string;
  provider: LlmProviderId;
  usage: {
    inputTokens: number | null;
    outputTokens: number | null;
  };
  latencyMs: number;
}

/** Provider-independent interface for LLM completions. */
export interface ILlmProvider {
  readonly id: LlmProviderId;
  readonly modelId: string;
  readonly enabled: boolean;
  readonly supportsJsonMode: boolean;
  complete(request: LlmAnalysisRequest, context: LlmAnalysisContext): Promise<LlmAnalysisResult>;
  verify(): Promise<{ verified: boolean; message: string }>;
}

/** Provider-independent interface for embeddings. */
export interface IEmbeddingProvider {
  readonly id: string;
  readonly modelId: string;
  readonly dimensions: number;
  readonly enabled: boolean;
  embed(
    texts: readonly string[],
    context: IEmbeddingContext,
  ): Promise<{
    vectors: number[][];
    modelId: string;
    dimensions: number;
    tokensUsed: number | null;
    latencyMs: number;
  }>;
  verify(): Promise<{ verified: boolean; message: string }>;
}

/** Prompt registry entry. */
export interface AnalysisPrompt {
  version: string;
  systemPrompt: string;
  userPromptTemplate: (input: AnalysisInput) => string;
  description: string;
}

/** Configuration for the analysis service. */
export interface AnalysisServiceConfig {
  groq: {
    enabled: boolean;
    apiKey: string | null;
    baseUrl: string;
    model: string;
  };
  nvidia: {
    enabled: boolean;
    apiKey: string | null;
    baseUrl: string;
    model: string;
  };
  embedding: {
    enabled: boolean;
    providerId: string | null;
    modelId: string | null;
    baseUrl: string | null;
    dimensions: number | null;
  };
  maxConcurrency: number;
  timeoutMs: number;
  maxRetries: number;
  cacheEnabled: boolean;
  promptVersion: string;
}
