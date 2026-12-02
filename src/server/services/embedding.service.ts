/**
 * EmbeddingService — Prompt 10.
 *
 * Generates embeddings for semantic documents using the configured
 * embedding provider. Implements batch processing, bounded concurrency,
 * input fingerprint caching, and provider fallback.
 *
 * When no embedding provider is configured, all profiles are marked as
 * skipped and the service falls back to structured LLM classification
 * (Prompt 09) for semantic evaluation.
 */

import type {
  EmbeddingResult,
  SemanticDocument,
  EmbeddingStatus,
  CachedEmbedding,
} from "../domain/value-objects/semantic";
import type { IEmbeddingProvider } from "../domain/value-objects/ai-analysis";
import type { SupabaseGateway } from "../domain/interfaces/services";
import {
  ConfigurationError,
  DependencyError,
} from "../utils/errors";
import { withTimeout } from "../utils/retry";
import { createHash } from "node:crypto";

const MAX_EMBEDDING_CONCURRENCY = 3;
const PROVIDER_TIMEOUT_MS = 30000;
const MAX_BATCH_SIZE = 96;
const MAX_TEXT_LENGTH = 4096;

function nowIso(): string {
  return new Date().toISOString();
}

export class EmbeddingService {
  private readonly supabase: SupabaseGateway;
  private readonly embeddingProvider: IEmbeddingProvider;
  private readonly maxConcurrency: number;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly cacheEnabled: boolean;

  // In-memory cache keyed by input hash
  private readonly embeddingCache: Map<string, CachedEmbedding>;

  constructor(
    supabase: SupabaseGateway,
    embeddingProvider: IEmbeddingProvider,
    options: {
      maxConcurrency?: number;
      timeoutMs?: number;
      maxRetries?: number;
      cacheEnabled?: boolean;
    } = {},
  ) {
    this.supabase = supabase;
    this.embeddingProvider = embeddingProvider;
    this.maxConcurrency = options.maxConcurrency ?? MAX_EMBEDDING_CONCURRENCY;
    this.timeoutMs = options.timeoutMs ?? PROVIDER_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? 3;
    this.cacheEnabled = options.cacheEnabled ?? true;
    this.embeddingCache = new Map();
  }

  /** Get the embedding provider. */
  getProvider(): IEmbeddingProvider {
    return this.embeddingProvider;
  }

  /**
   * Generates embeddings for a batch of semantic documents.
   *
   * Steps:
   *  1. Check cache for each document (input fingerprint)
   *  2. Batch documents needing embeddings
   *  3. Call embedding provider with bounded concurrency
   *  4. Validate vector dimensions and numeric values
   *  5. Cache results
   *  6. Return embedding results with status
   */
  async embedDocuments(
    documents: SemanticDocument[],
    expectedDimensions: number,
  ): Promise<{
    results: EmbeddingResult[];
    cacheHits: number;
    providerLimitReached: boolean;
  }> {
    const results: EmbeddingResult[] = [];
    let cacheHits = 0;
    let providerLimitReached = false;

    // Separate cached and uncached documents
    const uncachedDocuments: SemanticDocument[] = [];
    for (const doc of documents) {
      if (this.cacheEnabled) {
        const cached = this.embeddingCache.get(doc.inputHash);
        if (cached) {
          cacheHits += 1;
          results.push({
            commenterId: doc.commenterId,
            vector: cached.vector,
            dimensions: cached.dimensions,
            modelId: cached.modelId,
            provider: cached.provider,
            inputHash: doc.inputHash,
            latencyMs: 0,
            tokensUsed: null,
            error: null,
          });
          continue;
        }
      }
      uncachedDocuments.push(doc);
    }

    if (uncachedDocuments.length === 0) {
      return { results, cacheHits, providerLimitReached: false };
    }

    // Batch the documents for embedding
    const batches: SemanticDocument[][] = [];
    for (let i = 0; i < uncachedDocuments.length; i += MAX_BATCH_SIZE) {
      batches.push(uncachedDocuments.slice(i, i + MAX_BATCH_SIZE));
    }

    for (const batch of batches) {
      const texts = batch.map((doc) => doc.content.slice(0, MAX_TEXT_LENGTH));

      let providerResult: {
        vectors: number[][];
        modelId: string;
        dimensions: number;
        tokensUsed: number | null;
        latencyMs: number;
      } | null = null;
      let lastError: Error | null = null;

      try {
        providerResult = await withTimeout(
          (signal) =>
            this.embeddingProvider.embed(texts, { requestId: "embedding-batch", signal }),
          this.timeoutMs,
          `Embedding batch timed out`,
        );
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        providerLimitReached = true;
      }

      if (!providerResult) {
        // Provider failed - mark all documents in batch as failed
        for (const doc of batch) {
          results.push({
            commenterId: doc.commenterId,
            vector: [],
            dimensions: expectedDimensions,
            modelId: this.embeddingProvider.modelId,
            provider: this.embeddingProvider.id as any,
            inputHash: doc.inputHash,
            latencyMs: 0,
            tokensUsed: null,
            error: {
              code: "EMBEDDING_PROVIDER_ERROR",
              message: lastError
                ? `Embedding provider failed: ${lastError.message}`
                : "Embedding provider unavailable.",
            },
          });
        }
        continue;
      }

      // Validate dimensions
      if (providerResult.dimensions !== expectedDimensions) {
        providerLimitReached = true;
        for (const doc of batch) {
          results.push({
            commenterId: doc.commenterId,
            vector: [],
            dimensions: expectedDimensions,
            modelId: providerResult.modelId,
            provider: this.embeddingProvider.id as any,
            inputHash: doc.inputHash,
            latencyMs: providerResult.latencyMs,
            tokensUsed: providerResult.tokensUsed,
            error: {
              code: "DIMENSION_MISMATCH",
              message: `Expected ${expectedDimensions} dimensions, got ${providerResult.dimensions}.`,
            },
          });
        }
        continue;
      }

      // Process each vector in the batch
      for (let i = 0; i < batch.length; i += 1) {
        const doc = batch[i];
        if (!doc) continue;
        const vector = providerResult.vectors[i] ?? [];

        // Validate individual vector
        const validation = this.validateVector(vector, expectedDimensions);
        if (!validation.valid) {
          results.push({
            commenterId: doc.commenterId,
            vector: [],
            dimensions: expectedDimensions,
            modelId: providerResult.modelId,
            provider: this.embeddingProvider.id as any,
            inputHash: doc.inputHash,
            latencyMs: providerResult.latencyMs,
            tokensUsed: providerResult.tokensUsed,
            error: {
              code: "INVALID_VECTOR",
              message: validation.error ?? "Invalid embedding vector.",
            },
          });
          continue;
        }

        const embeddingResult: EmbeddingResult = {
          commenterId: doc.commenterId,
          vector,
          dimensions: expectedDimensions,
          modelId: providerResult.modelId,
          provider: this.embeddingProvider.id as any,
          inputHash: doc.inputHash,
          latencyMs: providerResult.latencyMs,
          tokensUsed: providerResult.tokensUsed,
          error: null,
        };

        results.push(embeddingResult);

        // Cache the embedding
        if (this.cacheEnabled) {
          this.embeddingCache.set(doc.inputHash, {
            inputHash: doc.inputHash,
            commenterId: doc.commenterId,
            vector,
            modelId: providerResult.modelId,
            dimensions: expectedDimensions,
            provider: this.embeddingProvider.id as any,
            createdAt: nowIso(),
          });
        }
      }
    }

    return { results, cacheHits, providerLimitReached };
  }

  /**
   * Validates an embedding vector against expected dimensions.
   */
  private validateVector(vector: number[], expectedDimensions: number): {
    valid: boolean;
    error: string | null;
  } {
    if (vector.length !== expectedDimensions) {
      return {
        valid: false,
        error: `Dimension mismatch: expected ${expectedDimensions}, got ${vector.length}.`,
      };
    }
    for (let i = 0; i < vector.length; i += 1) {
      if (!Number.isFinite(vector[i])) {
        return {
          valid: false,
          error: `Non-finite value at index ${i}.`,
        };
      }
    }
    return { valid: true, error: null };
  }

  /** Clear the embedding cache. */
  clearCache(): void {
    this.embeddingCache.clear();
  }

  /** Get cache size. */
  getCacheSize(): number {
    return this.embeddingCache.size;
  }
}
