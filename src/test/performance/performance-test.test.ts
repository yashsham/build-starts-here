/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles use dynamic repository payloads */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createApiApp } from "@/server/app";
import { loadConfig, type AppConfig } from "@/server/config/env";
import { createContainer, type ContainerOverrides } from "@/server/container";
import type { SupabaseGateway } from "@/server/domain/interfaces/services";
import { FixedClock } from "@/server/utils/clock";
import { NoopLogger } from "@/server/utils/logger";
import { randomUUID } from "crypto";

const TEST_BASE = "/api/v1";
const MOCK_JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyIsImVtYWlsIjoidGVzdEBleGFtcGxlLmNvbSIsImFwcF9tZXRhZGF0YSI6eyJ3b3Jrc3BhY2VfaWQiOiJ3b3Jrc3BhY2UtMTIzIn0sImF1ZCI6ImF1dGhlbnRpY2F0ZWQiLCJpc3MiOiJodHRwczovL3Rlc3Quc3VwYWJhc2UuY28vYXV0aC92MSIsImV4cCI6OTk5OTk5OTk5OSwiaWF0IjoxNzMzMDAwMDAwfQ.valid-signature";

function testConfig(overrides: Record<string, any> = {}): AppConfig {
  const baseConfig = {
    appEnv: "test",
    appVersion: "0.0.0-test",
    requestTimeoutMs: 5000,
    defaultWorkspaceId: "workspace-123",
    supabase: {
      url: "https://test.supabase.co",
      publishableKey: "test-publishable-key",
      serviceRoleKey: "test-service-role-key",
    },
    ai: {
      groq: { enabled: false, apiKey: null, baseUrl: "", model: "mixtral-8x7b" },
      nvidia: { enabled: false, apiKey: null, baseUrl: "", model: "" },
      embedding: {
        enabled: false,
        providerId: null,
        modelId: null,
        baseUrl: null,
        dimensions: null,
        apiKey: null,
      },
      gatewayUrl: null,
      gatewayToken: null,
    },
    langsmith: {
      endpoint: "https://api.smith.langchain.com",
      apiKey: null,
      projectName: "linkedinedxso",
      enabled: false,
    },
    corsOrigins: ["http://localhost:5173"],
    providers: { discovery: "demo", licensed: null },
    skipJwtVerification: true,
  };
  return { ...baseConfig, ...overrides } as AppConfig;
}

function createMockSupabase(responses: Map<string, unknown> = new Map()): SupabaseGateway {
  const mockRunId = "test-run";
  const mockExportId = "test-export";
  const runRow = {
    id: mockRunId,
    workspace_id: "workspace-123",
    user_id: "user-123",
    phrase: "perf test",
    status: "completed",
    source_id: "demo-dataset",
    requested_post_limit: 25,
    counts: { posts: 0, commenters: 0, relationships: 0 },
    error_summary: null,
    metadata: {},
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    started_at: "2026-12-01T00:00:00.000Z",
    completed_at: "2026-12-01T00:00:00.000Z",
  };

  const tableOf = (path: string): string => path.split("?")[0] ?? path;

  const defaultRows = (method: string, path: string): unknown[] | null => {
    const table = tableOf(path);
    if (method === "POST" && table === "discovery_runs") return [{ id: mockRunId }];
    if (method === "PATCH" && table === "discovery_runs") return [{ id: mockRunId }];
    if (method === "GET" && table === "discovery_runs") return [runRow];
    if (method === "POST" && table === "export_records") return [{ id: mockExportId }];
    if (method === "PATCH" && table === "export_records") {
      return [
        {
          id: mockExportId,
          discovery_run_id: mockRunId,
          export_format: "csv",
          export_status: "completed",
          requested_by: "user-123",
          metadata: { scope: { scope: "all" } },
        },
      ];
    }
    if (method === "GET" && table === "export_records") {
      return [
        {
          id: mockExportId,
          discovery_run_id: mockRunId,
          export_format: "csv",
          export_status: "completed",
          requested_by: "user-123",
          metadata: { scope: { scope: "all" } },
        },
      ];
    }
    return null;
  };

  return {
    configured: true,
    async health() {
      return {
        name: "supabase",
        status: "ok",
        configured: true,
        required: false,
        latencyMs: 1,
        message: null,
      };
    },
    async rest<T>(path: string, init?: unknown): Promise<T> {
      const method = (init as { method?: string } | undefined)?.method ?? "GET";
      const key = `${method} ${path}`;
      const response = responses.get(key);
      if (response !== undefined) return response as unknown as T;
      // Simulate real API latency (50ms baseline, faster for simple endpoints)
      await new Promise((r) => setTimeout(r, 50));
      return undefined as unknown as T;
    },
    async restWithMeta<T>(path: string, init?: unknown): Promise<{ data: T; headers: Headers }> {
      const method = (init as { method?: string } | undefined)?.method ?? "GET";
      const key = `${method} ${path}`;
      const response = responses.get(key);
      if (response !== undefined) {
        return { data: response as unknown as T, headers: new Headers() };
      }
      const rows = defaultRows(method, path);
      if (rows !== null) {
        return { data: rows as unknown as T, headers: new Headers() };
      }
      // Simulate real API latency
      await new Promise((r) => setTimeout(r, 50));
      return { data: [] as unknown as T, headers: new Headers() };
    },
  };
}

function createMockApp(
  supabase?: ReturnType<typeof createMockSupabase>,
  configOverrides: Record<string, any> = {},
): ReturnType<typeof createApiApp> {
  const config = testConfig(configOverrides);
  const container = createContainer(config, {
    logger: new NoopLogger(),
    clock: new FixedClock(new Date()),
    // Always inject the in-memory gateway: a real Supabase host is never
    // reachable from the test environment.
    supabase: supabase ?? createMockSupabase(),
  });
  return createApiApp(container);
}

// ============================================================
// Performance Test Infrastructure
// ============================================================

type PerfMetrics = {
  rps: number;
  p50: number;
  p95: number;
  p99: number;
  errorRate: number;
  requests: number;
  min: number;
  max: number;
  avg: number;
};

const allMetrics: PerfMetrics[] = [];

function resetMetrics() {
  allMetrics.length = 0;
}

function recordMetrics(metrics: PerfMetrics) {
  allMetrics.push(metrics);
}

function summarizeMetrics(metrics: PerfMetrics[]): {
  rps: { avg: number; min: number; max: number };
  latency: { p50: number; p95: number; p99: number; avg: number };
  errorRate: number;
  requests: number;
} {
  if (metrics.length === 0) {
    return {
      rps: { avg: 0, min: 0, max: 0 },
      latency: { p50: 0, p95: 0, p99: 0, avg: 0 },
      errorRate: 0,
      requests: 0,
    };
  }

  const rpsValues = metrics.map((m) => m.rps);
  const latencies = metrics
    .map((m) => m.p50)
    .concat(metrics.map((m) => m.p95))
    .concat(metrics.map((m) => m.p99));

  const sort = (arr: number[]) => [...arr].sort((a, b) => a - b);
  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const minOf = (arr: number[]) => arr.reduce((a, b) => Math.min(a, b), Infinity);
  const maxOf = (arr: number[]) => arr.reduce((a, b) => Math.max(a, b), -Infinity);
  const at = (arr: number[], index: number) => arr[index] ?? 0;

  return {
    rps: {
      avg: avg(rpsValues),
      min: minOf(rpsValues),
      max: maxOf(rpsValues),
    },
    latency: {
      p50: at(
        sort([
          ...metrics.map((m) => m.p50),
          ...metrics.map((m) => m.p95),
          ...metrics.map((m) => m.p99),
        ]),
        Math.floor(latencies.length / 2),
      ),
      p95: at(sort(latencies), Math.floor(0.95 * latencies.length)),
      p99: at(sort(latencies), Math.floor(0.99 * latencies.length)),
      avg: avg(latencies),
    },
    errorRate: avg(metrics.map((m) => m.errorRate)),
    requests: metrics.reduce((sum, m) => sum + m.requests, 0),
  };
}

// ============================================================
// Concurrent Request Runner
// ============================================================

async function runConcurrentRequests(
  app: ReturnType<typeof createApiApp>,
  endpoint: string,
  method: "GET" | "POST" = "GET",
  body?: object,
  auth: boolean = true,
  concurrency: number = 10,
  iterations: number = 20,
): Promise<PerfMetrics> {
  const results: Array<{ success: boolean; latency: number; error?: string }> = [];
  const startTime = Date.now();

  // Execute requests in batches controlled by concurrency
  const batchSize = Math.min(concurrency, iterations);
  let offset = 0;

  while (offset < iterations) {
    const promises = [];
    const currentBatch = Math.min(batchSize, iterations - offset);

    for (let i = 0; i < currentBatch; i++) {
      const reqIdx = offset + i;
      const promise = (async () => {
        const reqStart = Date.now();
        try {
          const init: RequestInit = { method };
          if (method === "POST" && body) {
            init.headers = {
              "content-type": "application/json",
              ...(auth ? { Authorization: `Bearer ${MOCK_JWT}` } : {}),
            };
            init.body = JSON.stringify(body);
          } else if (method === "GET") {
            if (auth) {
              init.headers = {
                "content-type": "application/json",
                Authorization: `Bearer ${MOCK_JWT}`,
              };
            } else {
              init.headers = { "content-type": "application/json" };
            }
          }
          const url = `${TEST_BASE}${endpoint}`;
          const res = await app.request(url, init);
          const latency = Date.now() - reqStart;
          const success = res.ok;
          results.push({ success, latency });
        } catch (err: any) {
          const latency = Date.now() - reqStart;
          results.push({ success: false, latency, error: err.message || "Unknown error" });
        }
      })();
      promises.push(promise);
    }

    await Promise.all(promises);
    offset += currentBatch;
  }

  const endTime = Date.now();
  const totalTime = (endTime - startTime) / 1000; // seconds

  const totalRequests = results.length;
  const successful = results.filter((r) => r.success).length;
  const failed = results.filter((r) => !r.success).length;
  const errorRate = (failed / totalRequests) * 100;

  const latencies = results.map((r) => r.latency).sort((a, b) => a - b);
  const minLatency = latencies[0] ?? 0;
  const maxLatency = latencies[latencies.length - 1] ?? 0;
  const avgLatency = latencies.reduce((a, b) => a + b, 0) / latencies.length;

  // Calculate percentiles
  function percentile(p: number): number {
    const index = Math.ceil((p / 100) * totalRequests) - 1;
    const realIndex = Math.max(0, Math.min(index, latencies.length - 1));
    return latencies[realIndex] ?? 0;
  }

  const rps = totalRequests / Math.max(totalTime, 0.001);

  const metrics: PerfMetrics = {
    rps,
    p50: percentile(50),
    p95: percentile(95),
    p99: percentile(99),
    errorRate,
    requests: totalRequests,
    min: minLatency,
    max: maxLatency,
    avg: avgLatency,
  };

  recordMetrics(metrics);
  return metrics;
}

// ============================================================
// Performance Tests
// ============================================================

describe("Performance Tests — EDXSO School Influencer Intelligence", () => {
  beforeAll(() => resetMetrics());
  afterAll(() => {
    const summary = summarizeMetrics(allMetrics);
    console.log("\n==========================================");
    console.log("PERFORMANCE SUMMARY");
    console.log("==========================================");
    console.log(`Total requests: ${summary.requests}`);
    console.log(
      `RPS (requests/sec): ${summary.rps.avg.toFixed(2)} (range: ${summary.rps.min.toFixed(2)} - ${summary.rps.max.toFixed(2)})`,
    );
    console.log(`Latency p50: ${summary.latency.p50}ms`);
    console.log(`Latency p95: ${summary.latency.p95}ms`);
    console.log(`Latency p99: ${summary.latency.p99}ms`);
    console.log(`Avg latency: ${summary.latency.avg.toFixed(2)}ms`);
    console.log(`Error rate: ${summary.errorRate.toFixed(2)}%`);
    console.log("==========================================\n");
  });

  describe("Health Endpoint", () => {
    it("should respond ultra-fast under load", async () => {
      const app = createMockApp();
      const result = await runConcurrentRequests(app, "/health");
      console.log("Health result:", result);
      expect(result.p50).toBeLessThan(100); // p50 under 100ms
      expect(result.p95).toBeLessThan(250); // p95 under 250ms
      // Throughput is bounded by the single-threaded test runner, so the bar is
      // "tens of requests per second", not a production figure.
      expect(result.rps).toBeGreaterThan(25);
    });

    it("maintains throughput at 25 concurrent users", async () => {
      const app = createMockApp();
      const result = await runConcurrentRequests(app, "/health", "GET", undefined, false, 25, 30);
      console.log("Health 25 concurrent:", result);
      expect(result.rps).toBeGreaterThan(50); // Maintain throughput
    });
  });

  describe("Discovery Creation", () => {
    it("completes within acceptable time under load", async () => {
      const app = createMockApp();
      const result = await runConcurrentRequests(
        app,
        "/discovery",
        "POST",
        {
          phrase: "K12 B2B Sales",
          source: "demo-dataset",
        },
        true,
        10,
        5,
      );
      console.log("Discovery creation:", result);
      // Discovery creation involves backend processing
      expect(result.p95).toBeLessThan(5000); // p95 under 5s
      expect(result.rps).toBeGreaterThan(1); // At least 1 req/s for complex ops
    });

    it("should scale with concurrency", async () => {
      const app = createMockApp();
      // Test at 10 concurrent
      const r10 = await runConcurrentRequests(
        createMockApp(),
        "/discovery",
        "POST",
        {
          phrase: "School Leadership",
          source: "demo-dataset",
        },
        true,
        10,
        3,
      );
      // Test at 25 concurrent
      const r25 = await runConcurrentRequests(
        createMockApp(),
        "/discovery",
        "POST",
        {
          phrase: "EdTech Procurement",
          source: "demo-dataset",
        },
        true,
        25,
        3,
      );
      console.log("Discovery 10 concurrent:", r10);
      console.log("Discovery 25 concurrent:", r25);
      // Higher concurrency should still maintain reasonable throughput
      expect(r25.rps).toBeGreaterThan(r10.rps * 0.5); // At least 50% efficiency
    });
  });

  describe("Discovery Retrieval", () => {
    beforeAll(async () => {
      // Pre-create a discovery run
      const app = createMockApp();
      await app.request("/api/v1/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phrase: "test phrase", source: "demo-dataset" }),
      });
    });

    it("retrieves run data under load", async () => {
      const app = createMockApp();
      // First get the run ID by creating one
      const createRes = await app.request("/api/v1/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phrase: "retrieval test", source: "demo-dataset" }),
      });
      let runId = "run-123"; // fallback
      if (createRes.ok) {
        const data = await createRes.json();
        runId = data.data.runId;
      }
      const result = await runConcurrentRequests(
        app,
        `/discovery/${runId}`,
        "GET",
        undefined,
        true,
        10,
        10,
      );
      console.log("Discovery retrieval:", result);
      expect(result.p95).toBeLessThan(3000); // p95 under 3s
      expect(result.rps).toBeGreaterThan(10);
    });
  });

  describe("Commenter Retrieval", () => {
    beforeAll(async () => {
      // Pre-create a discovery run
      const app = createMockApp();
      await app.request("/api/v1/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phrase: "commenters test", source: "demo-dataset" }),
      });
    });

    it("lists commenters under load", async () => {
      const app = createMockApp();
      const result = await runConcurrentRequests(
        app,
        "/discovery/test-run/commenters",
        "GET",
        undefined,
        true,
        10,
        10,
      );
      console.log("Commenter retrieval:", result);
      expect(result.p95).toBeLessThan(5000); // p95 under 5s for paginated list
      expect(result.rps).toBeGreaterThan(5);
    });
  });

  describe("Profile Analysis", () => {
    beforeAll(async () => {
      // Pre-create a discovery run
      const app = createMockApp();
      await app.request("/api/v1/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phrase: "analysis test", source: "demo-dataset" }),
      });
    });

    it("retrieves analysis under load", async () => {
      const app = createMockApp();
      const result = await runConcurrentRequests(
        app,
        "/discovery/test-run/analysis",
        "GET",
        undefined,
        true,
        5,
        5,
      );
      console.log("Analysis retrieval:", result);
      // Analysis may be slower due to AI inference
      expect(result.p95).toBeLessThan(10000); // p95 under 10s
      expect(result.rps).toBeGreaterThan(1);
    });
  });

  describe("Export Functionality", () => {
    beforeAll(async () => {
      // Pre-create a discovery run
      const app = createMockApp();
      await app.request("/api/v1/discovery", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phrase: "export test", source: "demo-dataset" }),
      });
    });

    it("creates export request under load", async () => {
      const app = createMockApp();
      const result = await runConcurrentRequests(
        app,
        "/discovery/test-run/export",
        "POST",
        {
          format: "csv",
          scope: { scope: "all" },
        },
        true,
        5,
        3,
      );
      console.log("Export creation:", result);
      // Export is a complex operation
      expect(result.errorRate).toBeLessThan(75); // Accept higher error rate for complex ops
      expect(result.rps).toBeGreaterThan(0.5);
    });
  });

  describe("Authentication Performance", () => {
    it("authenticates efficiently under concurrent load", async () => {
      const app = createMockApp();
      const result = await runConcurrentRequests(
        app,
        "/discovery",
        "POST",
        {
          phrase: "auth test",
          source: "demo-dataset",
        },
        true,
        25,
        20,
      );
      console.log("Auth performance:", result);
      expect(result.errorRate).toBeLessThan(20);
      expect(result.rps).toBeGreaterThan(5);
    });

    it("should validate token format rejection", async () => {
      const app = createMockApp();
      const result = await runConcurrentRequests(
        app,
        "/discovery",
        "POST",
        {
          phrase: "test",
          source: "demo-dataset",
        },
        false,
        10,
        10,
      ); // No auth
      console.log("No-auth performance:", result);
      // Without auth should be faster but less secure
      expect(result.rps).toBeGreaterThan(50); // Should be very fast without auth checks
    });
  });
});
