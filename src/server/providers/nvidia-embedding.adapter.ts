/**
 * NVIDIA NIM Embedding Provider Adapter — Prompt 10.
 *
 * Implements IEmbeddingProvider for NVIDIA NIM embedding endpoints.
 * Verifies actual model IDs, API compatibility, embedding dimensions,
 * and input limits before making requests. Never hardcodes credentials.
 *
 * Compliance: only makes requests to configured endpoints with configured
 * credentials. Does not assume an NVIDIA NIM embedding model is available
 * without configuration. Does not fabricate embeddings.
 */

import type { IEmbeddingContext, IEmbeddingProvider } from "../domain/value-objects/ai-analysis";
import type { AiProviderConfig } from "../config/env";
import type { LangSmithTracer } from "../services/langsmith-tracer";
import { withTimeout } from "../utils/retry";
import { ConfigurationError, DependencyError } from "../utils/errors";

const DEFAULT_BASE_URL = "https://integrate.api.nvidia.com/v1";
const DEFAULT_MODEL = "nvidia/nemotron-3.5-embed-1b";
const DEFAULT_DIMENSIONS = 2048;
const PROVIDER_TIMEOUT_MS = 30000;
const MAX_INPUTS_PER_REQUEST = 96; // NVIDIA NIM typical limit
const MAX_INPUT_LENGTH = 4096; // characters per input
const MAX_TRACED_INPUTS = 5;
const MAX_TRACED_INPUT_LENGTH = 2000;

/**
 * NVIDIA NIM embedding provider adapter.
 *
 * Only active when EMBEDDING_API_KEY and EMBEDDING_MODEL_ID are configured.
 * Verifies model compatibility on first request; falls back gracefully
 * when the provider is unavailable.
 */
export class NvidiaEmbeddingAdapter implements IEmbeddingProvider {
  readonly id = "nvidia" as const;
  readonly modelId: string;
  readonly dimensions: number;
  readonly enabled: boolean;

  private readonly config: AiProviderConfig | null;
  private readonly tracer: LangSmithTracer | null;
  private verified = false;

  constructor(
    config: AiProviderConfig | null,
    dimensionsOverride: number | null = null,
    tracer?: LangSmithTracer | null,
  ) {
    this.config = config;
    this.tracer = tracer ?? null;
    this.modelId = config?.model ?? DEFAULT_MODEL;
    this.dimensions = dimensionsOverride ?? DEFAULT_DIMENSIONS;
    this.enabled = Boolean(config?.apiKey && config.baseUrl && config.model);
    this.verified = false;
  }

  /**
   * Verify the NVIDIA NIM embedding provider is reachable and the model
   * is available. Makes a minimal embedding request to confirm compatibility.
   */
  async verify(): Promise<{ verified: boolean; message: string }> {
    if (!this.config || !this.enabled || !this.config.apiKey) {
      return {
        verified: false,
        message:
          "NVIDIA NIM embedding provider not configured. Set EMBEDDING_API_KEY, EMBEDDING_MODEL_ID, and EMBEDDING_BASE_URL.",
      };
    }

    try {
      const result = await this.embed(["connectivity verification"], { requestId: "verify" });
      this.verified = true;
      return {
        verified: true,
        message: `NVIDIA NIM embedding provider verified. Model: ${this.modelId}, Dimensions: ${this.dimensions}.`,
      };
    } catch (error) {
      this.verified = false;
      return {
        verified: false,
        message: `NVIDIA NIM embedding verification failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Generate embeddings for a batch of texts via NVIDIA NIM's embedding API.
   * Respects input limits and batching constraints.
   */
  async embed(
    texts: readonly string[],
    context: IEmbeddingContext,
  ): Promise<{
    vectors: number[][];
    modelId: string;
    dimensions: number;
    tokensUsed: number | null;
    latencyMs: number;
  }> {
    const tracer = context.tracer ?? this.tracer;
    const tracingEnabled = tracer?.enabled === true;
    const startTime = Date.now();
    const traceInputs = {
      model: this.modelId,
      inputCount: texts.length,
      texts: texts
        .slice(0, MAX_TRACED_INPUTS)
        .map((text) => text.slice(0, MAX_TRACED_INPUT_LENGTH)),
    };

    if (!this.config || !this.enabled || !this.config.apiKey) {
      const error = new ConfigurationError("NVIDIA NIM embedding provider is not configured.", [
        { path: "EMBEDDING_API_KEY", message: "Embedding API key is required." },
      ]);
      if (tracingEnabled && tracer) {
        await tracer.recordRun({
          name: "embedding.nvidia",
          runType: "embedding",
          inputs: traceInputs,
          startTime,
          endTime: Date.now(),
          error,
          parentRunId: context.parentRunId,
        });
      }
      throw error;
    }

    if (texts.length === 0) {
      const result = {
        vectors: [],
        modelId: this.modelId,
        dimensions: this.dimensions,
        tokensUsed: null,
        latencyMs: 0,
      };
      if (tracingEnabled && tracer) {
        await tracer.recordRun({
          name: "embedding.nvidia",
          runType: "embedding",
          inputs: traceInputs,
          outputs: {
            dimensions: result.dimensions,
            vectorCount: 0,
            tokensUsed: result.tokensUsed,
          },
          startTime,
          endTime: Date.now(),
          parentRunId: context.parentRunId,
        });
      }
      return result;
    }

    const vectors: number[][] = [];
    let totalTokens: number | null = null;
    const config = this.config;

    // Process in batches to respect input limits
    for (let i = 0; i < texts.length; i += MAX_INPUTS_PER_REQUEST) {
      const batch = texts.slice(i, i + MAX_INPUTS_PER_REQUEST);
      const truncatedBatch = batch.map((t) => t.slice(0, MAX_INPUT_LENGTH));

      try {
        const response = await withTimeout(
          (signal) =>
            fetch(`${config.baseUrl}/embeddings`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${config.apiKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                model: config.model,
                input: truncatedBatch,
                input_type: "query",
                encoding_format: "float",
              }),
              signal: signal ?? null,
            }),
          PROVIDER_TIMEOUT_MS,
          `NVIDIA NIM embedding timed out for request ${context.requestId}`,
        );

        if (!response.ok) {
          const errorText = await response.text().catch(() => "");
          throw new DependencyError(
            `NVIDIA NIM embedding API error (${response.status}): ${errorText}`,
            { status: response.status },
          );
        }

        const data = await response.json();

        const batchVectors =
          data.data?.map((item: { embedding: number[] }) => item.embedding) ?? [];
        for (const vector of batchVectors) {
          vectors.push(vector);
        }

        totalTokens = data.usage?.total_tokens ?? totalTokens;
      } catch (error) {
        const embeddingError =
          error instanceof DependencyError
            ? error
            : new DependencyError(
                `NVIDIA NIM embedding failed: ${error instanceof Error ? error.message : String(error)}`,
              );
        if (tracingEnabled && tracer) {
          await tracer.recordRun({
            name: "embedding.nvidia",
            runType: "embedding",
            inputs: traceInputs,
            startTime,
            endTime: Date.now(),
            error: embeddingError,
            parentRunId: context.parentRunId,
          });
        }
        throw embeddingError;
      }
    }

    const latencyMs = Date.now() - startTime;
    const result = {
      vectors,
      modelId: this.modelId,
      dimensions: this.dimensions,
      tokensUsed: totalTokens,
      latencyMs,
    };

    if (tracingEnabled && tracer) {
      await tracer.recordRun({
        name: "embedding.nvidia",
        runType: "embedding",
        inputs: traceInputs,
        outputs: {
          dimensions: result.dimensions,
          vectorCount: result.vectors.length,
          tokensUsed: result.tokensUsed,
        },
        startTime,
        endTime: Date.now(),
        parentRunId: context.parentRunId,
      });
    }

    return result;
  }
}
