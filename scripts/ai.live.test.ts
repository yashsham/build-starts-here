/**
 * Live AI provider verification — `npm run verify:ai`.
 *
 * Loads the real local `.env` credentials and exercises the exact provider
 * adapters the API uses (Groq LLM, NVIDIA LLM fallback, NVIDIA embeddings).
 * No mocks and no fixtures: every assertion below is backed by a live call.
 */

import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { loadConfig } from "../src/server/config/env";
import { GroqLlmAdapter } from "../src/server/providers/groq-llm.adapter";
import { NvidiaLlmAdapter } from "../src/server/providers/nvidia-llm.adapter";
import { createEmbeddingProvider } from "../src/server/providers/embedding-provider";

function readEnvFile(file: string): Record<string, string> {
  const absolute = path.resolve(process.cwd(), file);
  if (!fs.existsSync(absolute)) return {};
  const output: Record<string, string> = {};
  for (const raw of fs.readFileSync(absolute, "utf8").split(/\r?\n/)) {
    const match = raw.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    const value = match[2].split(/\s+#/)[0].trim();
    if (key && value) output[key] = value;
  }
  return output;
}

const env = { ...readEnvFile(".env"), ...readEnvFile(".dev.vars") };
const config = loadConfig(env, { includeProcessEnv: false });

describe("live AI providers", () => {
  it("reports the configured provider models", () => {
    console.log(
      `Groq=${config.ai.groq.model} | NVIDIA=${config.ai.nvidia.model} | Embedding=${config.ai.embedding.modelId} (${config.ai.embedding.dimensions}d)`,
    );
    expect(config.ai.groq.enabled).toBe(true);
    expect(config.ai.nvidia.enabled).toBe(true);
    expect(config.ai.embedding.enabled).toBe(true);
  });

  it("verifies the Groq provider end-to-end", async () => {
    const groq = new GroqLlmAdapter(config.ai.groq);
    const result = await groq.verify();
    console.log(`groq.verify -> ${result.verified}: ${result.message}`);
    expect(result.verified).toBe(true);
  });

  it("verifies the NVIDIA provider end-to-end", async () => {
    const nvidia = new NvidiaLlmAdapter(config.ai.nvidia);
    const result = await nvidia.verify();
    console.log(`nvidia.verify -> ${result.verified}: ${result.message}`);
    expect(result.verified).toBe(true);
  });

  it("embeds text with the configured dimension count", async () => {
    const embedding = createEmbeddingProvider(
      config.ai.embedding.enabled,
      config.ai.embedding.providerId,
      config.ai.embedding.modelId,
      config.ai.embedding.baseUrl,
      config.ai.embedding.dimensions,
      config.ai.embedding.apiKey,
    );
    expect(embedding.enabled).toBe(true);

    const result = await embedding.embed(
      [
        "Director of Student Services for a mid-size K-12 district",
        "Procurement lead for classroom furniture",
      ],
      { requestId: "verify-ai" },
    );

    console.log(
      `embedding.embed -> vectors=${result.vectors.length} dims=${result.vectors[0]?.length ?? 0} latency=${result.latencyMs}ms`,
    );
    expect(result.vectors).toHaveLength(2);
    expect(result.vectors[0]?.length).toBe(config.ai.embedding.dimensions);
  });

  it("returns parseable JSON for a real analysis prompt", async () => {
    const groq = new GroqLlmAdapter(config.ai.groq);
    const analysis = await groq.complete(
      {
        systemPrompt:
          'You classify school-ecosystem relevance. Reply with JSON only: {"relevance_category":"high|medium|low|unknown","rationale":"...","indicators":["..."]}',
        userPrompt:
          "Commenter: District Director of Student Services. Comment: Looking for a vendor that can support our district-wide SEL rollout across 12 schools.",
        responseFormat: "json",
        temperature: 0,
        maxTokens: 300,
      },
      { requestId: "verify-ai" },
    );

    console.log(`groq.analysis -> ${analysis.text.slice(0, 220)}`);
    const parsed = JSON.parse(analysis.text) as { relevance_category?: string };
    expect(typeof parsed).toBe("object");
    expect(parsed.relevance_category).toBeTruthy();
  });
});
