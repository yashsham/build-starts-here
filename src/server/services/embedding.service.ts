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
  EmbeddingProviderId,
} from "../domain/value-objects/semantic";
import type { IEmbeddingProvider } from "../domain/value-objects/ai-analysis";
import type { SupabaseGateway } from "../domain/interfaces/services";
import { ConfigurationError, DependencyError } from "../utils/errors";
import { withTimeout } from "../utils/retry";
import { createHash } from "node:crypto";
import { logAiOperation } from "../utils/loggers";
import type { LangSmithTracer } from "./langsmith-tracer";

const MAX_EMBEDDING_CONCURRENCY = 3;
const PROVIDER_TIMEOUT_MS = 30000;
const MAX_BATCH_SIZE = 96;
const MAX_TEXT_LENGTH = 4096;

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Maps a provider implementation id onto the persisted provider identifier.
 * Anything that is not the NVIDIA NIM adapter is recorded as "none" so the
 * database only ever stores a known provider.
 */
function toEmbeddingProviderId(providerId: string): EmbeddingProviderId {
  return providerId === "nvidia" ? "nvidia" : "none";
}

export class EmbeddingService {
  private readonly supabase: SupabaseGateway;
  private readonly embeddingProvider: IEmbeddingProvider;
  private readonly maxConcurrency: number;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly cacheEnabled: boolean;
  private readonly tracer: LangSmithTracer | null;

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
      tracer?: LangSmithTracer | null;
    } = {},
  ) {
    this.supabase = supabase;
    this.embeddingProvider = embeddingProvider;
    this.maxConcurrency = options.maxConcurrency ?? MAX_EMBEDDING_CONCURRENCY;
    this.timeoutMs = options.timeoutMs ?? PROVIDER_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? 3;
    this.cacheEnabled = options.cacheEnabled ?? true;
    this.tracer = options.tracer ?? null;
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
    const parentRunId = crypto.randomUUID();
    const startedAtMs = Date.now();
    const tracer = this.tracer;
    const tracingEnabled = tracer?.enabled === true;

    // Separate cached and uncached documents
    const uncachedDocuments: SemanticDocument[] = [];
    for (const doc of documents) {
      if (this.cacheEnabled) {
        const cached = this.embeddingCache.get(doc.inputHash);
        if (cached) {
          cacheHits += 1;
          logAiOperation(
            "cache",
            this.embeddingProvider.modelId || "unknown",
            "embedding_generation",
            0,
            0,
            0,
            true,
            undefined,
            { cache: true, cacheHit: true, runId: "batch" },
          );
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
        logAiOperation(
          "cache",
          this.embeddingProvider.modelId || "unknown",
          "embedding_generation",
          0,
          0,
          0,
          false,
          undefined,
          { cache: true, cacheHit: false, runId: "batch", reason: "no_cached_embedding" },
        );
      }
      uncachedDocuments.push(doc);
    }

    if (uncachedDocuments.length === 0) {
      await this.recordEmbeddingRun({
        parentRunId,
        startedAtMs,
        documents,
        results,
        cacheHits,
        expectedDimensions,
        error: null,
      });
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

      const providerStartTime = Date.now();
      try {
        providerResult = await withTimeout(
          (signal) =>
            this.embeddingProvider.embed(texts, {
              requestId: "embedding-batch",
              signal,
              parentRunId,
              tracer: this.tracer,
            }),
          this.timeoutMs,
          `Embedding batch timed out`,
        );
        const latencyMs = Date.now() - providerStartTime;
        const inputTokenCount = providerResult.tokensUsed ?? texts.length * 80; // rough estimate
        logAiOperation(
          this.embeddingProvider.id || "unknown",
          this.embeddingProvider.modelId || "unknown",
          "embedding_generation",
          latencyMs,
          inputTokenCount,
          0, // embeddings typically don't have output tokens
          true,
          undefined,
          { runId: "batch", batchSize: texts.length },
        );
      } catch (error) {
        const latencyMs = Date.now() - providerStartTime;
        logAiOperation(
          this.embeddingProvider.id || "unknown",
          this.embeddingProvider.modelId || "unknown",
          "embedding_generation",
          latencyMs,
          0,
          0,
          false,
          error instanceof Error ? error : new Error(String(error)),
          { runId: "batch", batchSize: texts.length },
        );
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
            provider: toEmbeddingProviderId(this.embeddingProvider.id),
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
            provider: toEmbeddingProviderId(this.embeddingProvider.id),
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
            provider: toEmbeddingProviderId(this.embeddingProvider.id),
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
          provider: toEmbeddingProviderId(this.embeddingProvider.id),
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
            provider: toEmbeddingProviderId(this.embeddingProvider.id),
            createdAt: nowIso(),
          });
        }
      }
    }

    await this.recordEmbeddingRun({
      parentRunId,
      startedAtMs,
      documents,
      results,
      cacheHits,
      expectedDimensions,
      error: null,
    });

    return { results, cacheHits, providerLimitReached };
  }

  /**
   * Records the LangSmith parent run for a batch embedding operation.
   *
   * The provider-level runs (`embedding.nvidia`) are nested under this run
   * through the shared parent run id.
   */
  private async recordEmbeddingRun(input: {
    parentRunId: string;
    startedAtMs: number;
    documents: SemanticDocument[];
    results: EmbeddingResult[];
    cacheHits: number;
    expectedDimensions: number;
    error: Error | null;
  }): Promise<void> {
    const tracer = this.tracer;
    if (!tracer?.enabled) return;

    const failed = input.results.filter((result) => result.error !== null).length;

    await tracer.recordRun({
      id: input.parentRunId,
      name: "embedding_generation",
      runType: "chain",
      inputs: {
        documentCount: input.documents.length,
        expectedDimensions: input.expectedDimensions,
        provider: this.embeddingProvider.id,
        model: this.embeddingProvider.modelId,
      },
      outputs: {
        vectorCount: input.results.length,
        dimensions: input.expectedDimensions,
        cacheHits: input.cacheHits,
        failedCount: failed,
      },
      startTime: input.startedAtMs,
      endTime: Date.now(),
      error: input.error,
      tags: ["embedding_generation"],
      metadata: {
        provider: this.embeddingProvider.id,
        model: this.embeddingProvider.modelId,
      },
    });
  }

  /**
   * Validates an embedding vector against expected dimensions.
   */
  private validateVector(
    vector: number[],
    expectedDimensions: number,
  ): {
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
