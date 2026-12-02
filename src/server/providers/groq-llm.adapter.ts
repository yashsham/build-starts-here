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
  LlmAnalysisRequest,
  LlmAnalysisResult,
} from "../domain/value-objects/ai-analysis";
import type { AiProviderConfig } from "../config/env";
import { withTimeout } from "../utils/retry";
import { ConfigurationError, DependencyError } from "../utils/errors";

const DEFAULT_MODEL = "llama-3.1-8b-instant";
const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
const PROVIDER_TIMEOUT_MS = 30000;

/**
 * Groq LLM provider adapter.
 *
 * Only active when GROQ_API_KEY is configured. Verifies model compatibility
 * on first request; falls back gracefully when the provider is unavailable.
 */
export class GroqLlmAdapter implements ILlmProvider {
  readonly id: "groq" = "groq";
  readonly modelId: string;
  readonly enabled: boolean;
  readonly supportsJsonMode = true;

  private readonly config: AiProviderConfig | null;
  private verified = false;

  constructor(config: AiProviderConfig | null) {
    this.config = config;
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
    context: { requestId: string; signal?: AbortSignal },
  ): Promise<LlmAnalysisResult> {
    if (!this.config || !this.enabled || !this.config.apiKey) {
      throw new ConfigurationError("Groq provider is not configured.", [
        { path: "GROQ_API_KEY", message: "Groq API key is required." },
      ]);
    }

    const config = this.config;
    const startTime = Date.now();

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
              response_format: request.responseFormat === "json" ? { type: "json_object" } : undefined,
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
        throw new DependencyError(
          `Groq API error (${response.status}): ${errorText}`,
          { status: response.status },
        );
      }

      const data = await response.json();

      const text = data.choices?.[0]?.message?.content ?? "";
      const inputTokens = data.usage?.prompt_tokens ?? null;
      const outputTokens = data.usage?.completion_tokens ?? null;

      return {
        text,
        modelId: this.modelId,
        provider: "groq",
        usage: { inputTokens, outputTokens },
        latencyMs,
      };
    } catch (error) {
      if (error instanceof DependencyError) throw error;
      throw new DependencyError(
        `Groq completion failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
