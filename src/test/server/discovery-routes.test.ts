// @vitest-environment node

import { describe, expect, it } from "vitest";

import { json, testApp } from "./helpers";

interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details: { path: string; message: string }[];
  };
  meta: { requestId: string; timestamp: string };
}

const RUN_ID = "2f6c1f0e-6f6a-4a0e-9b1a-0f6f8a1c2d3e";

describe("discovery endpoints are contract-only in this phase", () => {
  it("returns 501 for a valid create request and creates no run", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phrase: "school enrolment", source: "demo-dataset" }),
    });
    const body = await json<ErrorResponse>(response);

    expect(response.status).toBe(501);
    expect(body.error.code).toBe("NOT_IMPLEMENTED");
    expect(body.error.details.map((detail) => detail.path)).toContain("endpoint");
    expect(body.meta.requestId).toBeTruthy();
    expect(JSON.stringify(body)).not.toMatch(/"runId"|"id"\s*:/);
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

  it("accepts LinkedIn post URLs and still declines to run them", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        phrase: "school enrolment",
        source: "linkedin-urls",
        postUrls: ["https://www.linkedin.com/posts/some-school_activity-123"],
      }),
    });

    expect(response.status).toBe(501);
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

  it("accepts a valid idempotency key", async () => {
    const app = testApp();
    const response = await app.request("/api/v1/discovery", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "Idempotency-Key": "run-2026-12-01-0001",
      },
      body: JSON.stringify({ phrase: "school enrolment", source: "demo-dataset" }),
    });

    expect(response.status).toBe(501);
  });

  it("returns 501 with the run id for read endpoints", async () => {
    const app = testApp();

    const run = await app.request(`/api/v1/discovery/${RUN_ID}`);
    expect(run.status).toBe(501);

    const posts = await app.request(`/api/v1/discovery/${RUN_ID}/posts?limit=10`);
    expect(posts.status).toBe(501);

    const commenters = await app.request(`/api/v1/discovery/${RUN_ID}/commenters`);
    expect(commenters.status).toBe(501);

    const results = await app.request(`/api/v1/discovery/${RUN_ID}/results`);
    expect(results.status).toBe(501);
  });

  it("validates the run id before returning 501", async () => {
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
