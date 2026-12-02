// @vitest-environment node

import { describe, expect, it } from "vitest";

import type { LogFields, Logger } from "@/server/domain/interfaces/services";

import { testApp } from "./helpers";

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

  it("logs one warn line for an expected 501 and no stack", async () => {
    const { logger, entries } = capturingLogger();
    const app = testApp(undefined, { logger });

    await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "school enrolment", source: "demo-dataset" }),
    });

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: "warn",
      event: "http.error",
      fields: { status: 501, code: "NOT_IMPLEMENTED", stack: null },
    });
  });

  it("logs one warn line for a validation error", async () => {
    const { logger, entries } = capturingLogger();
    const app = testApp(undefined, { logger });

    await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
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
