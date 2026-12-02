/**
 * Embedding Provider Interface and Fallback — Prompt 09.
 *
 * Defines the IEmbeddingProvider interface and provides a no-op
 * implementation when no embedding provider is configured.
 *
 * When embeddings are unavailable, the analysis service falls back to
 * structured LLM classification through Groq. It does not silently
 * substitute keyword matching.
 */

import type { IEmbeddingProvider } from "../domain/value-objects/ai-analysis";

/**
 * No-op embedding provider. Used when no embedding provider is configured.
 * All methods report disabled/unavailable.
 */
export class NoopEmbeddingProvider implements IEmbeddingProvider {
  readonly id = "none";
  readonly modelId = "none";
  readonly dimensions = 0;
  readonly enabled = false;

  async embed(): Promise<{
    vectors: number[][];
    modelId: string;
    dimensions: number;
  }> {
    return { vectors: [], modelId: "none", dimensions: 0 };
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
 * provider when no embedding provider is configured.
 */
export function createEmbeddingProvider(
  enabled: boolean,
  providerId: string | null,
  modelId: string | null,
  baseUrl: string | null,
  dimensions: number | null,
  apiKey: string | null,
): IEmbeddingProvider {
  if (!enabled || !providerId || !modelId || !baseUrl || !apiKey) {
    return new NoopEmbeddingProvider();
  }

  // A real embedding provider adapter would be instantiated here based on
  // providerId. Currently no embedding provider adapters are implemented;
  // the no-op fallback is returned and the service uses structured LLM
  // classification instead.
  return new NoopEmbeddingProvider();
}
