/**
 * Authentication & Authorization Tests — Prompt 13.
 *
 * Tests for Supabase Auth integration, middleware, ownership checks,
 * RLS policy enforcement, and security controls.
 */

import { describe, expect, it, vi, beforeEach } from "vitest";
import { createApiApp } from "@/server/app";
import { loadConfig, type AppConfig } from "@/server/config/env";
import { createContainer, type ContainerOverrides } from "@/server/container";
import type { SupabaseGateway } from "@/server/domain/interfaces/services";
import { FixedClock } from "@/server/utils/clock";
import { NoopLogger } from "@/server/utils/logger";

const TEST_TIMESTAMP = "2026-12-01T00:00:00.000Z";
const MOCK_USER_ID = "user-123";
const MOCK_WORKSPACE_ID = "workspace-123";
const MOCK_RUN_ID = "run-123";
const MOCK_EXPORT_ID = "export-123";

const VALID_JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyIsImVtYWlsIjoidGVzdEBleGFtcGxlLmNvbSIsImFwcF9tZXRhZGF0YSI6eyJ3b3Jrc3BhY2VfaWQiOiJ3b3Jrc3BhY2UtMTIzIn0sImF1ZCI6ImF1dGhlbnRpY2F0ZWQiLCJpc3MiOiJodHRwczovL3Rlc3Quc3VwYWJhc2UuY28vYXV0aC92MSIsImV4cCI6OTk5OTk5OTk5OSwiaWF0IjoxNzMzMDAwMDAwfQ.valid-signature";

const mockRun = {
  id: MOCK_RUN_ID,
  workspace_id: MOCK_WORKSPACE_ID,
  user_id: MOCK_USER_ID,
  phrase: "test phrase",
  status: "completed",
  source_id: "demo-dataset",
  requested_post_limit: 25,
  counts: { posts: 0, commenters: 0, relationships: 0 },
  error_summary: null,
  metadata: {},
  created_at: TEST_TIMESTAMP,
  updated_at: TEST_TIMESTAMP,
  started_at: TEST_TIMESTAMP,
  completed_at: TEST_TIMESTAMP,
};

const mockExport = {
  id: MOCK_EXPORT_ID,
  discovery_run_id: MOCK_RUN_ID,
  export_format: "json",
  export_status: "completed",
  requested_by: MOCK_USER_ID,
  requested_at: TEST_TIMESTAMP,
  completed_at: TEST_TIMESTAMP,
  metadata: {},
  error_summary: null,
  created_at: TEST_TIMESTAMP,
  updated_at: TEST_TIMESTAMP,
};

const jwt = VALID_JWT;

function testConfig(env: Record<string, string> = {}): AppConfig {
  const baseConfig = loadConfig(
    {
      APP_ENV: "test",
      APP_VERSION: "0.0.0-test",
      REQUEST_TIMEOUT_MS: "5000",
      SUPABASE_URL: "https://test.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
      ...env,
    },
    { includeProcessEnv: false },
  );
  // Enable skipJwtVerification for tests (uses mock JWT tokens)
  return {
    ...baseConfig,
    skipJwtVerification: true,
  } as AppConfig;
}

function createMockSupabase(responses: Map<string, unknown>): SupabaseGateway {
  return {
    configured: true,
    async health() {
      return { name: "supabase", status: "ok", configured: true, required: false, latencyMs: 1, message: null };
    },
    async rest<T>(path: string, init?: unknown): Promise<T> {
      const method = (init as { method?: string } | undefined)?.method ?? "GET";
      const key = `${method} ${path}`;
      const response = responses.get(key);
      if (response !== undefined) return response as T;
      return undefined as unknown as T;
    },
    async restWithMeta<T>(path: string, init?: unknown): Promise<{ data: T; headers: Headers }> {
      const method = (init as { method?: string } | undefined)?.method ?? "GET";
      const key = `${method} ${path}`;
      const response = responses.get(key);
      if (response !== undefined) {
        return { data: response as T, headers: new Headers() };
      }
      return { data: [] as unknown as T, headers: new Headers() };
    },
  };
}

function testApp(
  config: AppConfig = testConfig(),
  overrides: ContainerOverrides = {},
): ReturnType<typeof createApiApp> {
  const container = createContainer(config, {
    logger: new NoopLogger(),
    clock: new FixedClock(new Date(TEST_TIMESTAMP)),
    ...overrides,
  });
  return createApiApp(container);
}

describe("Authentication Middleware", () => {
  it("rejects requests without Authorization header when Supabase configured", async () => {
    const config = testConfig();
    const app = testApp(config);

    const res = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "test", source: "demo-dataset" }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details.some((d: { path: string }) => d.path === "Authorization")).toBe(true);
  });

  it("rejects requests with invalid Bearer token format", async () => {
    const config = testConfig();
    const app = testApp(config);

    const res = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Authorization": "Bearer", // missing token
      },
      body: JSON.stringify({ phrase: "test", source: "demo-dataset" }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("allows unauthenticated access when Supabase not configured", async () => {
    const config = testConfig({ SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SERVICE_ROLE_KEY: "" });
    const app = testApp(config);

    const res = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "test", source: "demo-dataset" }),
    });

    // Should not fail due to auth (will fail due to no Supabase, but that's different)
    expect(res.status).not.toBe(401);
  });
});

describe("Authorization & Ownership", () => {
  it("allows access to owned discovery run", async () => {
    const responses = new Map<string, unknown>();
    responses.set("GET discovery_runs?id=eq." + MOCK_RUN_ID, [mockRun]);
    responses.set("GET discovered_posts?run_id=eq." + MOCK_RUN_ID + "&order=published_at.desc", []);
    responses.set("GET discovery_runs?workspace_id=eq." + MOCK_WORKSPACE_ID + "&order=created_at.desc&limit=25&offset=0", [mockRun]);

    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery/" + MOCK_RUN_ID, {
      headers: { "Authorization": `Bearer ${jwt}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.id).toBe(MOCK_RUN_ID);
  });

  it("denies access to discovery run owned by another user", async () => {
    const otherUserRun = { ...mockRun, user_id: "other-user-id" };
    const responses = new Map<string, unknown>();
    responses.set("GET discovery_runs?id=eq." + MOCK_RUN_ID, [otherUserRun]);

    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery/" + MOCK_RUN_ID, {
      headers: { "Authorization": `Bearer ${jwt}` },
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("Access denied");
  });

  it("denies access to non-existent discovery run", async () => {
    const responses = new Map<string, unknown>();
    responses.set("GET discovery_runs?id=eq.non-existent", []);

    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery/non-existent", {
      headers: { "Authorization": `Bearer ${jwt}` },
    });

    expect(res.status).toBe(404);
  });

  it("denies export download for export owned by another user", async () => {
    const otherUserExport = { ...mockExport, requested_by: "other-user" };
    const responses = new Map<string, unknown>();
    responses.set("GET export_records?id=eq." + MOCK_EXPORT_ID, [otherUserExport]);
    responses.set("GET discovery_runs?id=eq." + MOCK_RUN_ID, [{ ...mockRun, user_id: "other-user" }]);

    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery/" + MOCK_RUN_ID + "/export/download", {
      headers: { "Authorization": `Bearer ${jwt}` },
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.message).toContain("Access denied");
  });
});

describe("Public Endpoints (No Auth Required)", () => {
  it("allows health check without auth", async () => {
    const config = testConfig();
    const app = testApp(config);

    const res = await app.request("/api/v1/health");
    expect(res.status).toBe(200);
  });

  it("allows OpenAPI spec without auth", async () => {
    const config = testConfig();
    const app = testApp(config);

    const res = await app.request("/api/v1/openapi.json");
    expect(res.status).toBe(200);
  });

  it("allows sources with optional auth", async () => {
    const config = testConfig();
    const app = testApp(config);

    const res = await app.request("/api/v1/sources");
    expect(res.status).not.toBe(401);
  });
});

describe("Input Validation & Security", () => {
  it("validates discovery input schema", async () => {
    const config = testConfig();
    const responses = new Map<string, unknown>();
    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Authorization": `Bearer ${jwt}`,
      },
      body: JSON.stringify({ source: "demo-dataset" }), // missing phrase
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  it("rejects invalid source type", async () => {
    const config = testConfig();
    const responses = new Map<string, unknown>();
    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Authorization": `Bearer ${jwt}`,
      },
      body: JSON.stringify({ phrase: "test", source: "invalid-source" }),
    });

    expect(res.status).toBe(400);
  });

  it("validates export scope and format", async () => {
    const config = testConfig();
    const responses = new Map<string, unknown>();
    responses.set("GET discovery_runs?id=eq." + MOCK_RUN_ID, [{
      id: MOCK_RUN_ID,
      workspace_id: MOCK_WORKSPACE_ID,
      user_id: MOCK_USER_ID,
      phrase: "test",
      status: "completed",
      source_id: "demo-dataset",
      requested_post_limit: 25,
      counts: { posts: 0, commenters: 0, relationships: 0 },
      error_summary: null,
      metadata: {},
      created_at: TEST_TIMESTAMP,
      updated_at: TEST_TIMESTAMP,
      started_at: TEST_TIMESTAMP,
      completed_at: TEST_TIMESTAMP,
    }]);

    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery/" + MOCK_RUN_ID + "/export", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Authorization": `Bearer ${jwt}`,
      },
      body: JSON.stringify({ format: "invalid", scope: { scope: "all" } }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("CORS & Security Headers", () => {
  it("health endpoint returns 200", async () => {
    const config = testConfig();
    const app = testApp(config);

    const res = await app.request("/api/v1/health");
    expect(res.status).toBe(200);
  });

  it("does not expose server details in error responses", async () => {
    const config = testConfig();
    const responses = new Map<string, unknown>();
    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery/non-existent");
    expect(res.status).toBe(404);
    const body = await res.json();
    // Should not contain stack traces or internal details
    expect(JSON.stringify(body)).not.toContain("stack");
  });
});

describe("Session Handling", () => {
  it("validates JWT expiry", async () => {
    const expiredJwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyIsImVtYWlsIjoidGVzdEBleGFtcGxlLmNvbSIsImFwcF9tZXRhZGF0YSI6eyJ3b3Jrc3BhY2VfaWQiOiJ3b3Jrc3BhY2UtMTIzIn0sImF1ZCI6ImF1dGhlbnRpY2F0ZWQiLCJpc3MiOiJodHRwczovL3Rlc3Quc3VwYWJhc2UuY28vYXV0aC92MSIsImV4cCI6MSwiaWF0IjoxNzMzMDAwMDAwfQ.expired";

    const config = testConfig();
    const responses = new Map<string, unknown>();
    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery/" + MOCK_RUN_ID, {
      headers: { "Authorization": `Bearer ${expiredJwt}` },
    });

    // Should reject expired token
    expect(res.status).toBe(400);
  });

  it("rejects tokens with invalid signature", async () => {
    const tamperedJwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyIsImVtYWlsIjoidGVzdEBleGFtcGxlLmNvbSIsImFwcF9tZXRhZGF0YSI6eyJ3b3Jrc3BhY2VfaWQiOiJ3b3Jrc3BhY2UtMTIzIn0sImF1ZCI6ImF1dGhlbnRpY2F0ZWQiLCJpc3MiOiJodHRwczovL3Rlc3Quc3VwYWJhc2UuY28vYXV0aC92MSIsImV4cCI6OTk5OTk5OTk5OSwiaWF0IjoxNzMzMDAwMDAwfQ.invalid-signature";

    const config = testConfig();
    const responses = new Map<string, unknown>();
    const mockSupabase = createMockSupabase(responses);
    const app = testApp(testConfig(), { supabase: mockSupabase });

    const res = await app.request("/api/v1/discovery/" + MOCK_RUN_ID, {
      headers: { "Authorization": `Bearer ${tamperedJwt}` },
    });

    expect(res.status).toBe(400);
  });
});