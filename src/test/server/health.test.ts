// @vitest-environment node

import { describe, expect, it } from "vitest";

import { fakeSupabase, json, TEST_TIMESTAMP, testApp, testConfig } from "./helpers";

interface HealthResponse {
  data: {
    status: string;
    checks: { name: string; status: string; required: boolean; message: string | null }[];
    version: string;
    environment: string;
    timestamp: string;
  };
  meta: { requestId: string; timestamp: string };
}

const SUPABASE_ENV = {
  SUPABASE_URL: "https://test.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "p".repeat(24),
};

describe("GET /api/v1/health", () => {
  it("returns a stable success envelope and reports disabled dependencies", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/health");
    const body = await json<HealthResponse>(response);

    expect(response.status).toBe(200);
    expect(body.data.status).toBe("ok");
    expect(body.data.version).toBe("0.0.0-test");
    expect(body.data.environment).toBe("test");
    expect(body.data.timestamp).toBe(TEST_TIMESTAMP);
    expect(body.meta.timestamp).toBe(TEST_TIMESTAMP);
    expect(body.meta.requestId).toBeTruthy();

    const supabase = body.data.checks.find((check) => check.name === "supabase");
    const groq = body.data.checks.find((check) => check.name === "ai.groq");
    expect(supabase?.status).toBe("not_configured");
    expect(groq?.status).toBe("not_configured");
  });

  it("reports a configured Supabase dependency as healthy", async () => {
    const app = testApp(testConfig(SUPABASE_ENV), { supabase: fakeSupabase({ configured: true }) });
    const response = await app.request("/api/v1/health");
    const body = await json<HealthResponse>(response);

    expect(response.status).toBe(200);
    const supabase = body.data.checks.find((check) => check.name === "supabase");
    expect(supabase?.status).toBe("ok");
    expect(supabase?.required).toBe(false);
  });

  it("degrades but stays available when an optional dependency fails", async () => {
    const app = testApp(testConfig(SUPABASE_ENV), {
      supabase: fakeSupabase({
        configured: true,
        health: async () => ({
          name: "supabase",
          status: "error",
          configured: true,
          required: false,
          latencyMs: null,
          message: "Supabase health check failed.",
        }),
      }),
    });

    const response = await app.request("/api/v1/health");
    const body = await json<HealthResponse>(response);

    expect(response.status).toBe(200);
    expect(body.data.status).toBe("degraded");
  });

  it("returns 503 when a required dependency fails in production", async () => {
    const app = testApp(
      testConfig({
        APP_ENV: "production",
        SUPABASE_URL: "https://test.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "s".repeat(32),
      }),
      {
        supabase: fakeSupabase({
          configured: true,
          health: async () => ({
            name: "supabase",
            status: "error",
            configured: true,
            required: false,
            latencyMs: null,
            message: "down",
          }),
        }),
      },
    );

    const response = await app.request("/api/v1/health");
    const body = await json<HealthResponse>(response);

    expect(response.status).toBe(503);
    expect(body.data.status).toBe("unhealthy");
    expect(body.data.checks.find((check) => check.name === "supabase")?.required).toBe(true);
  });

  it("echoes a valid correlation ID and replaces an invalid one", async () => {
    const app = testApp();

    const accepted = await app.request("/api/v1/health", {
      headers: { "x-request-id": "req_12345678" },
    });
    expect(accepted.headers.get("x-request-id")).toBe("req_12345678");

    const rejected = await app.request("/api/v1/health", {
      headers: { "x-request-id": "bad" },
    });
    const rejectedId = rejected.headers.get("x-request-id");
    expect(rejectedId).toBeTruthy();
    expect(rejectedId).not.toBe("bad");
    expect(rejectedId?.length).toBeGreaterThan(8);
  });

  it("sets no-store caching on API responses", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/health");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
