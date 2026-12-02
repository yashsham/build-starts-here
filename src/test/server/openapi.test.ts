// @vitest-environment node

import { describe, expect, it } from "vitest";

import { json, testApp } from "./helpers";

interface OpenApiDocument {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, unknown> };
}

describe("GET /api/v1/openapi.json", () => {
  it("publishes the versioned contract with every planned path", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/openapi.json");
    const body = await json<OpenApiDocument>(response);

    expect(response.status).toBe(200);
    expect(body.openapi).toBe("3.1.0");
    expect(Object.keys(body.paths).sort()).toEqual([
      "/discovery",
      "/discovery/{id}",
      "/discovery/{id}/commenters",
      "/discovery/{id}/posts",
      "/discovery/{id}/results",
      "/health",
      "/openapi.json",
      "/sources",
    ]);
  });

  it("marks discovery operations as unimplemented instead of advertising success", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/openapi.json");
    const body = await json<OpenApiDocument>(response);

    const create = body.paths["/discovery"]?.["post"] as {
      "x-implementation-status": string;
      responses: Record<string, unknown>;
    };

    expect(create["x-implementation-status"]).toBe("not_implemented");
    expect(Object.keys(create.responses)).toContain("501");
    expect(Object.keys(create.responses)).not.toContain("201");
  });

  it("keeps health and sources documented as implemented", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/openapi.json");
    const body = await json<OpenApiDocument>(response);

    const health = body.paths["/health"]?.["get"] as { responses: Record<string, unknown> };
    expect(Object.keys(health.responses)).toContain("200");
    expect(body.components.schemas["HealthResponse"]).toBeDefined();
    expect(body.components.schemas["DataSource"]).toBeDefined();
  });

  it("rejects source filters that are not in the contract", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/sources?kind=unknown");
    expect(response.status).toBe(400);
  });
});
