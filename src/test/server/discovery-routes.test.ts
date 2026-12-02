// @vitest-environment node

import { describe, expect, it } from "vitest";

import { json, testApp } from "./helpers";
import { fakeSupabase } from "./helpers";

interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details: { path: string; message: string }[];
  };
  meta: { requestId: string; timestamp: string };
}

interface SuccessResponse {
  data: {
    runId: string;
    phrase: string;
    sourceId: string;
    targetCount: number;
    actualCount: number;
    completionStatus: string;
    reason: string | null;
    posts: Array<{
      url: string;
      authorName: string | null;
      publishedAt: string | null;
      snippet: string | null;
      relevanceStatus: string;
    }>;
    warnings: string[];
  };
  meta: { requestId: string; timestamp: string };
}

const RUN_ID = "2f6c1f0e-6f6a-4a0e-9b1a-0f6f8a1c2d3e";

function configuredGateway() {
  return fakeSupabase({ configured: true });
}

describe("discovery endpoints (POST /api/v1/discovery)", () => {
  it("returns 502 when Supabase is not configured", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "school enrolment", source: "demo-dataset" }),
    });
    const body = await json<ErrorResponse>(response);

    expect(response.status).toBe(502);
    expect(body.error.code).toBe("DEPENDENCY_ERROR");
    expect(body.meta.requestId).toBeTruthy();
  });

  it("rejects a create request without a phrase", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: "demo-dataset" }),
    });
    const body = await json<ErrorResponse>(response);

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details.some((detail) => detail.path === "phrase")).toBe(true);
  });

  it("rejects malformed JSON without a stack trace", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{ not json",
    });
    const body = await json<ErrorResponse>(response);

    expect(response.status).toBe(400);
    expect(body.error.message).toBe("Request body must be valid JSON.");
    expect(JSON.stringify(body)).not.toContain("at ");
  });

  it("requires post URLs for the linkedin-urls source", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "school enrolment", source: "linkedin-urls" }),
    });
    const body = await json<ErrorResponse>(response);

    expect(response.status).toBe(400);
    expect(body.error.details.some((detail) => detail.path === "postUrls")).toBe(true);
  });

  it("rejects non-LinkedIn post URLs", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phrase: "school enrolment",
        source: "linkedin-urls",
        postUrls: ["https://example.com/posts/1"],
      }),
    });

    expect(response.status).toBe(400);
  });

  it("rejects an invalid idempotency key", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": "short",
      },
      body: JSON.stringify({ phrase: "school enrolment", source: "demo-dataset" }),
    });

    expect(response.status).toBe(400);
  });

  it("accepts a valid idempotency key and returns 502 when Supabase is not configured", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": "run-2026-12-01-0001",
      },
      body: JSON.stringify({ phrase: "school enrolment", source: "demo-dataset" }),
    });

    expect(response.status).toBe(502);
  });

  it("executes discovery end-to-end for the K12 B2B Sales demo query", async () => {
    const app = testApp(undefined, { supabase: configuredGateway() });
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "K12 B2B Sales", source: "demo-dataset" }),
    });
    const body = await json<SuccessResponse>(response);

    expect(response.status).toBe(201);
    expect(body.data.phrase).toBe("K12 B2B Sales");
    expect(body.data.sourceId).toBe("demo-dataset");
    expect(body.data.targetCount).toBe(5);
    expect(body.data.actualCount).toBeGreaterThan(0);
    expect(body.data.actualCount).toBeLessThanOrEqual(5);
    expect(body.data.completionStatus).toBe("complete");
    expect(body.data.posts).toHaveLength(body.data.actualCount);
    for (const post of body.data.posts) {
      expect(post.url).toBeDefined();
      expect(post.authorName).toBeDefined();
      expect(post.publishedAt).toBeDefined();
      expect(post.snippet).toBeDefined();
      expect(post.relevanceStatus).toBeDefined();
    }
    expect(body.meta.requestId).toBeTruthy();
  });

  it("orders posts newest first", async () => {
    const app = testApp(undefined, { supabase: configuredGateway() });
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "K12 B2B Sales", source: "demo-dataset" }),
    });
    const body = await json<SuccessResponse>(response);

    const dates = body.data.posts.map((p) => p.publishedAt).filter((d): d is string => d !== null);

    for (let i = 1; i < dates.length; i++) {
      expect(new Date(dates[i - 1]!).getTime()).toBeGreaterThanOrEqual(
        new Date(dates[i]!).getTime(),
      );
    }
  });

  it("limits to 5 posts even when more are available", async () => {
    const app = testApp(undefined, { supabase: configuredGateway() });
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phrase: "K12 B2B Sales",
        source: "demo-dataset",
        requestedPostLimit: 5,
      }),
    });
    const body = await json<SuccessResponse>(response);

    expect(body.data.actualCount).toBeLessThanOrEqual(5);
    expect(body.data.targetCount).toBe(5);
  });

  it("returns fewer than 5 when requested limit is lower", async () => {
    const app = testApp(undefined, { supabase: configuredGateway() });
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phrase: "K12 B2B Sales",
        source: "demo-dataset",
        requestedPostLimit: 2,
      }),
    });
    const body = await json<SuccessResponse>(response);

    expect(body.data.targetCount).toBe(2);
    expect(body.data.actualCount).toBeLessThanOrEqual(2);
  });

  it("rejects unknown source", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "school enrolment", source: "unknown-source" }),
    });
    const body = await json<ErrorResponse>(response);

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });
});

describe("discovery read endpoints (GET /api/v1/discovery/:id)", () => {
  it("returns 502 when Supabase is not configured", async () => {
    const app = testApp();

    const run = await app.request(`/api/v1/discovery/${RUN_ID}`);
    expect(run.status).toBe(502);

    const posts = await app.request(`/api/v1/discovery/${RUN_ID}/posts?limit=10`);
    expect(posts.status).toBe(502);

    const commenters = await app.request(`/api/v1/discovery/${RUN_ID}/commenters`);
    expect(commenters.status).toBe(502);

    const results = await app.request(`/api/v1/discovery/${RUN_ID}/results`);
    expect(results.status).toBe(501); // results is still NotImplemented
  });

  it("validates the run id before returning an error", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery/not%20a%20valid%20id");
    expect(response.status).toBe(400);
  });

  it("validates pagination on nested collections", async () => {
    const app = testApp();
    const response = await app.request(`/api/v1/discovery/${RUN_ID}/posts?limit=500`);
    const body = await json<ErrorResponse>(response);

    expect(response.status).toBe(400);
    expect(body.error.details.some((detail) => detail.path === "limit")).toBe(true);
  });
});

describe("unknown API routes", () => {
  it("returns the error envelope with 404", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/does-not-exist");
    const body = await json<ErrorResponse>(response);

    expect(response.status).toBe(404);
    expect(body.error.code).toBe("NOT_FOUND");
    expect(body.meta.requestId).toBeTruthy();
  });
});
