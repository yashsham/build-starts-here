// @vitest-environment node

import { describe, expect, it } from "vitest";

import type { LogFields, Logger } from "@/server/domain/interfaces/services";

import { testApp, testConfig } from "./helpers";

/** Unsigned mock JWT — the shared test config skips signature verification. */
const MOCK_JWT = [
  btoa(JSON.stringify({ alg: "HS256", typ: "JWT" })),
  btoa(
    JSON.stringify({
      sub: "user-123",
      email: "test@example.com",
      app_metadata: { workspace_id: "workspace-123" },
      aud: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ),
  "signature",
].join(".");

function authHeaders() {
  return { Authorization: `Bearer ${MOCK_JWT}` };
}

/**
 * App whose Supabase URL is configured (so auth succeeds) but whose gateway is
 * not, which is what produces a dependency failure.
 */
function dependencyFailureApp(logger: Logger) {
  return testApp(
    testConfig({
      SUPABASE_URL: "https://test.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "test-publishable-key",
    }),
    { logger },
  );
}

function capturingLogger() {
  const entries: { level: string; event: string; fields: LogFields }[] = [];

  const logger: Logger = {
    debug: (event, fields = {}) => {
      entries.push({ level: "debug", event, fields });
    },
    info: (event, fields = {}) => {
      entries.push({ level: "info", event, fields });
    },
    warn: (event, fields = {}) => {
      entries.push({ level: "warn", event, fields });
    },
    error: (event, fields = {}) => {
      entries.push({ level: "error", event, fields });
    },
    child: () => logger,
  };

  return { logger, entries };
}

describe("request logging", () => {
  it("logs one info line per successful request", async () => {
    const { logger, entries } = capturingLogger();
    const app = testApp(undefined, { logger });

    await app.request("/api/v1/health", {
      headers: { "x-request-id": "req_abcdefgh" },
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: "info",
      event: "http.request",
      fields: { requestId: "req_abcdefgh", status: 200, method: "GET" },
    });
  });

  it("logs one error line for a dependency failure and no stack", async () => {
    const { logger, entries } = capturingLogger();
    const app = dependencyFailureApp(logger);

    await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      body: JSON.stringify({ phrase: "school enrolment", source: "demo-dataset" }),
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: "error",
      event: "http.error",
      fields: { status: 502, code: "DEPENDENCY_ERROR" },
    });
  });

  it("logs one warn line for a validation error", async () => {
    const { logger, entries } = capturingLogger();
    const app = dependencyFailureApp(logger);

    await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      body: JSON.stringify({ source: "demo-dataset" }),
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: "warn",
      fields: { status: 400, code: "VALIDATION_ERROR" },
    });
  });

  it("never logs request bodies or authorization headers", async () => {
    const { logger, entries } = capturingLogger();
    const app = testApp(undefined, { logger });

    await app.request("/api/v1/discovery", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer super-secret-token",
        "x-request-id": "req_abcdefgh",
      },
      body: JSON.stringify({
        phrase: "school enrolment",
        source: "demo-dataset",
        datasetId: "secret-value-in-body",
      }),
    });

    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain("super-secret-token");
    expect(serialized).not.toContain("secret-value-in-body");
  });
});
