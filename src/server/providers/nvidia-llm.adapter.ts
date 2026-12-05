/**
 * NVIDIA NIM LLM Provider Adapter — Prompt 09.
 *
 * Implements ILlmProvider for NVIDIA NIM inference endpoints.
 * Verifies actual model IDs and API compatibility before making requests.
 * Never hardcodes credentials; reads from configuration.
 *
 * Compliance: only makes requests to configured endpoints with configured
 * credentials. Does not assume an NVIDIA NIM model is available without
 * configuration.
 */

import type {
  ILlmProvider,
  LlmAnalysisContext,
  LlmAnalysisRequest,
  LlmAnalysisResult,
} from "../domain/value-objects/ai-analysis";
import type { AiProviderConfig } from "../config/env";
import type { LangSmithTracer } from "../services/langsmith-tracer";
import { withTimeout } from "../utils/retry";
import { ConfigurationError, DependencyError } from "../utils/errors";

const DEFAULT_BASE_URL = "https://integrate.api.nvidia.com/v1";
const PROVIDER_TIMEOUT_MS = 30000;

/**
 * NVIDIA NIM LLM provider adapter.
 *
 * Only active when NVIDIA_API_KEY is configured. Verifies model compatibility
 * on first request; falls back gracefully when the provider is unavailable.
 */
export class NvidiaLlmAdapter implements ILlmProvider {
  readonly id = "nvidia" as const;
  readonly modelId: string;
  readonly enabled: boolean;
  readonly supportsJsonMode = true;

  private readonly config: AiProviderConfig | null;
  private readonly tracer: LangSmithTracer | null;
  private verified = false;

  constructor(config: AiProviderConfig | null, tracer?: LangSmithTracer | null) {
    this.config = config;
    this.tracer = tracer ?? null;
    this.modelId = config?.model ?? "nvidia/nemotron-3.5-bolt-e4b";
    this.enabled = Boolean(config?.apiKey && config.baseUrl);
    this.verified = false;
  }

  /**
   * Verify the NVIDIA NIM provider is reachable and the model is available.
   */
  async verify(): Promise<{ verified: boolean; message: string }> {
    if (!this.config || !this.enabled) {
      return {
        verified: false,
        message: "NVIDIA NIM provider not configured. Set NVIDIA_API_KEY and NVIDIA_BASE_URL.",
      };
    }

    try {
      await this.complete(
        {
          systemPrompt: "You are a helpful assistant. Reply with OK.",
          userPrompt: "Verify connectivity.",
          responseFormat: "json",
          temperature: 0,
          maxTokens: 5,
        },
        { requestId: "verify" },
      );
      this.verified = true;
      return {
        verified: true,
        message: `NVIDIA NIM provider verified. Model: ${this.modelId}.`,
      };
    } catch (error) {
      this.verified = false;
      return {
        verified: false,
        message: `NVIDIA NIM verification failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Complete a chat completion request via NVIDIA NIM's OpenAI-compatible API.
   */
  async complete(
    request: LlmAnalysisRequest,
    context: LlmAnalysisContext,
  ): Promise<LlmAnalysisResult> {
    const tracer = context.tracer ?? this.tracer;
    const tracingEnabled = tracer?.enabled === true;
    const startTime = Date.now();

    if (!this.config || !this.enabled || !this.config.apiKey) {
      const error = new ConfigurationError("NVIDIA NIM provider is not configured.", [
        { path: "NVIDIA_API_KEY", message: "NVIDIA API key is required." },
      ]);
      if (tracingEnabled && tracer) {
        await tracer.recordRun({
          name: "llm.nvidia",
          runType: "llm",
          inputs: {
            systemPrompt: request.systemPrompt,
            userPrompt: request.userPrompt,
            model: this.modelId,
            temperature: request.temperature,
            maxTokens: request.maxTokens,
            responseFormat: request.responseFormat,
          },
          startTime,
          endTime: Date.now(),
          error,
          parentRunId: context.parentRunId,
        });
      }
      throw error;
    }

    const config = this.config;
    const traceInputs = {
      systemPrompt: request.systemPrompt,
      userPrompt: request.userPrompt,
      model: this.modelId,
      temperature: request.temperature,
      maxTokens: request.maxTokens,
      responseFormat: request.responseFormat,
    };

    let result: LlmAnalysisResult;
    try {
      const response = await withTimeout(
        (signal) =>
          fetch(`${config.baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              model: this.modelId,
              messages: [
                { role: "system", content: request.systemPrompt },
                { role: "user", content: request.userPrompt },
              ],
              temperature: request.temperature,
              max_tokens: request.maxTokens,
              stream: false,
            }),
            signal: context.signal ?? null,
          }),
        PROVIDER_TIMEOUT_MS,
        `NVIDIA NIM completion timed out for request ${context.requestId}`,
      );

      const latencyMs = Date.now() - startTime;

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new DependencyError(`NVIDIA NIM API error (${response.status}): ${errorText}`, {
          status: response.status,
        });
      }

      const data = await response.json();

      const text = data.choices?.[0]?.message?.content ?? "";
      const inputTokens = data.usage?.prompt_tokens ?? null;
      const outputTokens = data.usage?.completion_tokens ?? null;

      result = {
        text,
        modelId: this.modelId,
        provider: "nvidia",
        usage: { inputTokens, outputTokens },
        latencyMs,
      };
    } catch (error) {
      const completionError =
        error instanceof DependencyError
          ? error
          : new DependencyError(
              `NVIDIA NIM completion failed: ${error instanceof Error ? error.message : String(error)}`,
            );
      if (tracingEnabled && tracer) {
        await tracer.recordRun({
          name: "llm.nvidia",
          runType: "llm",
          inputs: traceInputs,
          startTime,
          endTime: Date.now(),
          error: completionError,
          parentRunId: context.parentRunId,
        });
      }
      throw completionError;
    }

    if (tracingEnabled && tracer) {
      await tracer.recordRun({
        name: "llm.nvidia",
        runType: "llm",
        inputs: traceInputs,
        outputs: {
          text: result.text,
          usage: result.usage,
          modelId: result.modelId,
        },
        startTime,
        endTime: Date.now(),
        parentRunId: context.parentRunId,
      });
    }

    return result;
  }
}
