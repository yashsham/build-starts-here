import type { LangSmithTracer } from "../../services/langsmith-tracer";

export type ProviderCapabilityState = "supported" | "unsupported" | "unknown";

export interface ProviderCapabilities {
  postSearch: ProviderCapabilityState;
  commentRetrieval: ProviderCapabilityState;
  profileEnrichment: ProviderCapabilityState;
  pagination: "cursor" | "offset" | "none" | "unknown";
  completenessReporting: boolean;
  maxPageSize: number | null;
  /** Fields this provider can enrich (only meaningful when profileEnrichment is supported/unknown). */
  supportedFields?: string[];
  /** Whether the provider requires authentication. */
  authenticationRequired?: boolean;
  /** Source ID for enrichment provider capabilities. */
  sourceId?: string;
  /** Maximum profiles per enrichment request. */
  maxProfilesPerRequest?: number | null;
}

export interface ProviderRequestContext {
  requestId: string;
  signal?: AbortSignal;
  parentRunId?: string | null;
  tracer?: LangSmithTracer | null;
}

export interface ProviderPage<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  retrievedCount: number;
  totalAvailable: number | null;
  completeness: "complete" | "partial" | "unknown";
  warnings: string[];
}

/** Provider-neutral post shape. Mapping to DiscoveredPost adds provenance. */
export interface ProviderPost {
  providerPostId: string | null;
  url: string | null;
  authorName: string | null;
  authorProfileUrl: string | null;
  publishedAt: string | null;
  snippet: string | null;
}

/** Provider-neutral commenter shape. Mapping resolves identity separately. */
export interface ProviderCommenter {
  providerProfileId: string | null;
  profileUrl: string | null;
  name: string | null;
  headline: string | null;
  currentRole: string | null;
  organization: string | null;
  location: string | null;
  commentId: string | null;
  commentedAt: string | null;
  excerpt: string | null;
}

export interface ProviderPostRef {
  providerPostId: string;
  url: string | null;
}

export interface PostQuery {
  phrase: string;
  limit: number;
  since: string | null;
  locale: string | null;
}

export interface PostSearchProvider {
  readonly id: string;
  readonly capabilities: ProviderCapabilities;
  searchPosts(
    query: PostQuery,
    context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderPost>>;
}

export interface CommenterSourceProvider {
  readonly id: string;
  readonly capabilities: ProviderCapabilities;
  listCommenters(
    post: ProviderPostRef,
    context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderCommenter>>;
}

export interface ProfileEnrichmentProvider {
  readonly id: string;
  enrich(
    profileUrls: readonly string[],
    context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderCommenter>>;
}

export interface LlmCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  responseFormat: "json" | "text";
  temperature: number;
  maxTokens: number;
}

export interface LlmCompletionResult {
  text: string;
  modelId: string;
  usage: {
    inputTokens: number | null;
    outputTokens: number | null;
  };
}

export interface LlmProvider {
  readonly id: string;
  readonly modelId: string;
  complete(
    request: LlmCompletionRequest,
    context: ProviderRequestContext,
  ): Promise<LlmCompletionResult>;
}

export interface EmbeddingResult {
  vectors: number[][];
  modelId: string;
  dimensions: number;
}

/**
 * Embeddings are deliberately provider-neutral and optional. Do not assume
 * Groq exposes an embeddings endpoint. Availability must be verified before an
 * adapter is enabled; structured LLM classification remains the fallback.
 */
export interface EmbeddingProvider {
  readonly id: string;
  readonly modelId: string;
  readonly dimensions: number | null;
  embed(texts: readonly string[], context: ProviderRequestContext): Promise<EmbeddingResult>;
}
