// @vitest-environment node

import { describe, expect, it } from "vitest";

import { describeConfig, loadConfig } from "@/server/config/env";
import { ConfigurationError } from "@/server/utils/errors";

const BASE = {
  APP_ENV: "test",
  APP_VERSION: "0.0.0-test",
  REQUEST_TIMEOUT_MS: "5000",
};

function parse(env: Record<string, string> = {}) {
  return loadConfig({ ...BASE, ...env }, { includeProcessEnv: false });
}

function expectConfigurationError(fn: () => unknown): ConfigurationError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigurationError);
    return error as ConfigurationError;
  }
  throw new Error("Expected ConfigurationError to be thrown.");
}

describe("configuration validation", () => {
  it("uses safe defaults and keeps optional providers disabled", () => {
    const config = parse();

    expect(config.appEnv).toBe("test");
    expect(config.supabase).toBeNull();
    expect(config.ai.groq.enabled).toBe(false);
    expect(config.ai.nvidia.enabled).toBe(false);
    expect(config.providers.discovery).toBe("none");
    expect(config.providers.licensed).toBeNull();
  });

  it("rejects a Supabase key without a URL", () => {
    const error = expectConfigurationError(() =>
      parse({ SUPABASE_PUBLISHABLE_KEY: "p".repeat(24) }),
    );

    expect(error.details.some((detail) => detail.path === "SUPABASE_URL")).toBe(true);
  });

  it("rejects an invalid Supabase URL", () => {
    const error = expectConfigurationError(() => parse({ SUPABASE_URL: "not-a-url" }));

    expect(error.details.some((detail) => detail.path === "SUPABASE_URL")).toBe(true);
  });

  it("requires Supabase in production", () => {
    const error = expectConfigurationError(() =>
      loadConfig({ APP_ENV: "production" }, { includeProcessEnv: false }),
    );

    const paths = error.details.map((detail) => detail.path);
    expect(paths).toContain("SUPABASE_URL");
    expect(paths).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("accepts a production configuration with server-side credentials", () => {
    const config = loadConfig(
      {
        APP_ENV: "production",
        SUPABASE_URL: "https://test.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "s".repeat(32),
      },
      { includeProcessEnv: false },
    );

    expect(config.supabase?.url).toBe("https://test.supabase.co");
    expect(config.supabase?.serviceRoleKey).toHaveLength(32);
  });

  it("supports the legacy anon key alias", () => {
    const config = parse({
      SUPABASE_URL: "https://test.supabase.co",
      SUPABASE_ANON_KEY: "a".repeat(24),
    });

    expect(config.supabase?.publishableKey).toHaveLength(24);
  });

  it("enables AI providers only when keys are supplied", () => {
    const config = parse({
      GROQ_API_KEY: "groq-test-key",
      NVIDIA_API_KEY: "nvidia-test-key",
    });

    expect(config.ai.groq.enabled).toBe(true);
    expect(config.ai.nvidia.enabled).toBe(true);
    expect(config.ai.groq.model).toBe("llama-3.3-70b-versatile");
    expect(config.ai.nvidia.model).toBe("meta/llama-3.1-70b-instruct");
  });

  it("rejects incomplete licensed-provider mode", () => {
    const error = expectConfigurationError(() => parse({ DISCOVERY_PROVIDER: "licensed" }));

    const paths = error.details.map((detail) => detail.path);
    expect(paths).toContain("LICENSED_PROVIDER_ID");
    expect(paths).toContain("LICENSED_PROVIDER_BASE_URL");
    expect(paths).toContain("LICENSED_PROVIDER_API_KEY");
  });

  it("accepts a complete licensed-provider configuration", () => {
    const config = parse({
      DISCOVERY_PROVIDER: "licensed",
      LICENSED_PROVIDER_ID: "provider-x",
      LICENSED_PROVIDER_BASE_URL: "https://provider.example.com",
      LICENSED_PROVIDER_API_KEY: "licensed-super-secret-value",
    });

    expect(config.providers.licensed?.enabled).toBe(true);
    expect(config.providers.licensed?.providerId).toBe("provider-x");
  });

  it("rejects a timeout outside the Workers-safe range", () => {
    const error = expectConfigurationError(() => parse({ REQUEST_TIMEOUT_MS: "999" }));

    expect(error.details.some((detail) => detail.path === "REQUEST_TIMEOUT_MS")).toBe(true);
  });

  it("ignores empty strings", () => {
    const config = parse({ SUPABASE_URL: "   " });
    expect(config.supabase).toBeNull();
  });

  it("never exposes secrets in the safe config summary", () => {
    const serviceRole = "service-role-secret-value-1234567890";
    const groqKey = "groq-secret-value-1234567890";
    const config = loadConfig(
      {
        APP_ENV: "production",
        SUPABASE_URL: "https://test.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: serviceRole,
        GROQ_API_KEY: groqKey,
      },
      { includeProcessEnv: false },
    );

    const serialized = JSON.stringify(describeConfig(config));
    expect(serialized).not.toContain(serviceRole);
    expect(serialized).not.toContain(groqKey);
    expect(serialized).toContain("test.supabase.co");
    expect(serialized).toContain('"hasServiceRoleKey":true');
  });
});
