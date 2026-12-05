/**
 * Embedding Provider Factory — Prompt 10.
 *
 * Exports the NoopEmbeddingProvider fallback and the NVIDIA NIM embedding
 * adapter. Creates the appropriate provider from configuration.
 *
 * When no embedding provider is configured, the no-op provider is returned
 * and the service falls back to structured LLM classification through Groq.
 * It does not silently substitute keyword matching.
 */

import type { IEmbeddingContext, IEmbeddingProvider } from "../domain/value-objects/ai-analysis";
import type { AiProviderConfig } from "../config/env";
import type { LangSmithTracer } from "../services/langsmith-tracer";
import { NvidiaEmbeddingAdapter } from "./nvidia-embedding.adapter";

/**
 * No-op embedding provider. Used when no embedding provider is configured.
 * All methods report disabled/unavailable.
 */
export class NoopEmbeddingProvider implements IEmbeddingProvider {
  readonly id = "none";
  readonly modelId = "none";
  readonly dimensions = 0;
  readonly enabled = false;

  async embed(
    _texts: readonly string[],
    _context: IEmbeddingContext,
  ): Promise<{
    vectors: number[][];
    modelId: string;
    dimensions: number;
    tokensUsed: number | null;
    latencyMs: number;
  }> {
    return { vectors: [], modelId: "none", dimensions: 0, tokensUsed: null, latencyMs: 0 };
  }

  async verify(): Promise<{ verified: boolean; message: string }> {
    return {
      verified: false,
      message: "No embedding provider configured. Using structured LLM classification fallback.",
    };
  }
}

/**
 * Creates an embedding provider from configuration. Returns a no-op
 * provider when no embedding provider is configured or when required
 * fields are missing.
 */
export function createEmbeddingProvider(
  enabled: boolean,
  providerId: string | null,
  modelId: string | null,
  baseUrl: string | null,
  dimensions: number | null,
  apiKey: string | null,
  tracer?: LangSmithTracer | null,
): IEmbeddingProvider {
  if (!enabled || !providerId || !modelId || !baseUrl || !apiKey) {
    return new NoopEmbeddingProvider();
  }

  if (providerId === "nvidia") {
    return new NvidiaEmbeddingAdapter(
      {
        model: modelId,
        baseUrl,
        apiKey,
        enabled: true,
      } as unknown as AiProviderConfig,
      dimensions ?? null,
      tracer,
    );
  }

  // Unknown provider ID: fall back to no-op rather than inventing an adapter.
  return new NoopEmbeddingProvider();
}

export { NvidiaEmbeddingAdapter };
