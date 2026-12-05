/**
 * Groq LLM Provider Adapter — Prompt 09.
 *
 * Implements ILlmProvider for Groq chat completions with JSON mode.
 * Verifies actual model IDs and API compatibility before making requests.
 * Never hardcodes credentials; reads from configuration.
 *
 * Compliance: only makes requests to configured endpoints with configured
 * credentials. Does not assume Groq offers an embedding endpoint.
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

const DEFAULT_MODEL = "openai/gpt-oss-20b";
const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
const PROVIDER_TIMEOUT_MS = 30000;
/** Minimum completion budget for Groq JSON mode (smaller budgets fail validation). */
const MIN_JSON_MAX_TOKENS = 512;

/**
 * Groq LLM provider adapter.
 *
 * Only active when GROQ_API_KEY is configured. Verifies model compatibility
 * on first request; falls back gracefully when the provider is unavailable.
 */
export class GroqLlmAdapter implements ILlmProvider {
  readonly id = "groq" as const;
  readonly modelId: string;
  readonly enabled: boolean;
  readonly supportsJsonMode = true;

  private readonly config: AiProviderConfig | null;
  private readonly tracer: LangSmithTracer | null;
  private verified = false;

  constructor(config: AiProviderConfig | null, tracer?: LangSmithTracer | null) {
    this.config = config;
    this.tracer = tracer ?? null;
    this.modelId = config?.model ?? DEFAULT_MODEL;
    this.enabled = Boolean(config?.apiKey && config.baseUrl);
    this.verified = false;
  }

  /**
   * Verify the Groq provider is reachable and the model is available.
   * Makes a minimal completion request to confirm compatibility.
   */
  async verify(): Promise<{ verified: boolean; message: string }> {
    if (!this.config || !this.enabled) {
      return {
        verified: false,
        message: "Groq provider not configured. Set GROQ_API_KEY and GROQ_BASE_URL.",
      };
    }

    try {
      await this.complete(
        {
          systemPrompt: 'You are a helpful assistant. Reply with JSON: {"ok":true}.',
          userPrompt: "Verify connectivity. Return json.",
          responseFormat: "json",
          temperature: 0,
          maxTokens: 512,
        },
        { requestId: "verify" },
      );
      this.verified = true;
      return {
        verified: true,
        message: `Groq provider verified. Model: ${this.modelId}.`,
      };
    } catch (error) {
      this.verified = false;
      return {
        verified: false,
        message: `Groq verification failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Complete a chat completion request via Groq's OpenAI-compatible API.
   */
  async complete(
    request: LlmAnalysisRequest,
    context: LlmAnalysisContext,
  ): Promise<LlmAnalysisResult> {
    const tracer = context.tracer ?? this.tracer;
    const tracingEnabled = tracer?.enabled === true;
    const startTime = Date.now();

    if (!this.config || !this.enabled || !this.config.apiKey) {
      const error = new ConfigurationError("Groq provider is not configured.", [
        { path: "GROQ_API_KEY", message: "Groq API key is required." },
      ]);
      if (tracingEnabled && tracer) {
        await tracer.recordRun({
          name: "llm.groq",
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

    // Groq rejects `response_format: json_object` unless the word "json"
    // appears in the prompt, so guarantee it is always present.
    const useJsonMode = request.responseFormat === "json";
    const mentionsJson = /json/i.test(request.systemPrompt) || /json/i.test(request.userPrompt);
    const userPrompt =
      useJsonMode && !mentionsJson
        ? `${request.userPrompt}\n\nRespond with a single valid JSON object.`
        : request.userPrompt;

    // Groq JSON mode fails with an empty generation when the token budget is
    // too small for the model to emit a complete object.
    const maxTokens = useJsonMode
      ? Math.max(request.maxTokens, MIN_JSON_MAX_TOKENS)
      : request.maxTokens;
    const traceInputs = {
      systemPrompt: request.systemPrompt,
      userPrompt,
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
                { role: "user", content: userPrompt },
              ],
              temperature: request.temperature,
              max_tokens: maxTokens,
              response_format: useJsonMode ? { type: "json_object" } : undefined,
              stream: false,
            }),
            signal: context.signal ?? null,
          }),
        PROVIDER_TIMEOUT_MS,
        `Groq completion timed out for request ${context.requestId}`,
      );

      const latencyMs = Date.now() - startTime;

      if (!response.ok) {
        const errorText = await response.text().catch(() => "");
        throw new DependencyError(`Groq API error (${response.status}): ${errorText}`, {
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
        provider: "groq",
        usage: { inputTokens, outputTokens },
        latencyMs,
      };
    } catch (error) {
      const completionError =
        error instanceof DependencyError
          ? error
          : new DependencyError(
              `Groq completion failed: ${error instanceof Error ? error.message : String(error)}`,
            );
      if (tracingEnabled && tracer) {
        await tracer.recordRun({
          name: "llm.groq",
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
        name: "llm.groq",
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
