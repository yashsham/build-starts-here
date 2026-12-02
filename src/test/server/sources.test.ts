// @vitest-environment node

import { describe, expect, it } from "vitest";

import { json, testApp, testConfig } from "./helpers";

interface Source {
  id: string;
  kind: string;
  status: string;
  capabilities: {
    postSearch: string;
    commentRetrieval: string;
    profileEnrichment: string;
    pagination: string;
    completenessReporting: string;
    fileImport: string;
    manualUrlIntake: string;
  };
  verification: { verification: string; configured: boolean };
  complianceNote: string;
}

interface SourceListResponse {
  data: Source[];
  meta: {
    requestId: string;
    timestamp: string;
    pagination: {
      limit: number;
      offset: number;
      total: number;
      hasMore: boolean;
      nextOffset: number | null;
    };
  };
}

describe("GET /api/v1/sources", () => {
  it("lists every configured channel with pagination metadata", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/sources");
    const body = await json<SourceListResponse>(response);

    expect(response.status).toBe(200);
    expect(body.data).toHaveLength(4);
    expect(body.data.map((source) => source.id)).toEqual([
      "demo-dataset",
      "uploaded-dataset",
      "linkedin-urls",
      "licensed-provider",
    ]);
    expect(body.meta.pagination).toEqual({
      limit: 25,
      offset: 0,
      total: 4,
      hasMore: false,
      nextOffset: null,
    });
  });

  it("never reports an unconfigured licensed provider as available", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/sources?kind=licensed_provider");
    const body = await json<SourceListResponse>(response);

    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.status).toBe("not_configured");
    expect(body.data[0]?.capabilities.postSearch).toBe("unsupported");
    expect(body.data[0]?.verification.verification).toBe("not_applicable");
  });

  it("reports a configured provider as unverified, not connected", async () => {
    const app = testApp(
      testConfig({
        DISCOVERY_PROVIDER: "licensed",
        LICENSED_PROVIDER_ID: "provider-x",
        LICENSED_PROVIDER_BASE_URL: "https://provider.example.com",
        LICENSED_PROVIDER_API_KEY: "licensed-super-secret-value",
      }),
    );
    const response = await app.request("/api/v1/sources?kind=licensed_provider");
    const body = await json<SourceListResponse>(response);

    expect(body.data[0]?.status).toBe("configured_unverified");
    expect(body.data[0]?.verification.verification).toBe("unverified");
    expect(body.data[0]?.capabilities.postSearch).toBe("unknown");
    expect(JSON.stringify(body)).not.toContain("licensed-super-secret-value");
  });

  it("paginates and filters without exposing secrets", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/sources?limit=2&offset=2");
    const body = await json<SourceListResponse>(response);

    expect(body.data).toHaveLength(2);
    expect(body.meta.pagination).toMatchObject({
      limit: 2,
      offset: 2,
      total: 4,
      hasMore: false,
      nextOffset: null,
    });
    expect(JSON.stringify(body)).not.toContain("apiKey");
  });

  it("rejects invalid pagination", async () => {
    const app = testApp();

    const zero = await app.request("/api/v1/sources?limit=0");
    expect(zero.status).toBe(400);
    const zeroBody = await json<{ error: { code: string; details: { path: string }[] } }>(zero);
    expect(zeroBody.error.code).toBe("VALIDATION_ERROR");
    expect(zeroBody.error.details.some((detail) => detail.path === "limit")).toBe(true);

    const tooLarge = await app.request("/api/v1/sources?limit=101");
    expect(tooLarge.status).toBe(400);
  });

  it("rejects an unknown source kind", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/sources?kind=scraper");
    expect(response.status).toBe(400);
  });
});
