// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  canonicalizeProfileUrl,
  resolveProfileIdentity,
} from "@/server/domain/value-objects/identity";
import { paginate } from "@/server/utils/pagination";
import { isValidRequestId, createRequestId } from "@/server/utils/request-id";
import { buildMeta, errorBody, successBody } from "@/server/utils/response";

describe("paginate", () => {
  const items = [1, 2, 3, 4, 5];

  it("returns a page plus exact totals", () => {
    expect(paginate(items, { limit: 2, offset: 2 })).toEqual({
      items: [3, 4],
      pagination: { limit: 2, offset: 2, total: 5, hasMore: true, nextOffset: 4 },
    });
  });

  it("returns an empty page beyond the end", () => {
    const page = paginate(items, { limit: 10, offset: 50 });
    expect(page.items).toEqual([]);
    expect(page.pagination.hasMore).toBe(false);
    expect(page.pagination.nextOffset).toBeNull();
  });

  it("rejects invalid pagination", () => {
    expect(() => paginate(items, { limit: 0, offset: 0 })).toThrow(RangeError);
    expect(() => paginate(items, { limit: 1, offset: -1 })).toThrow(RangeError);
    expect(() => paginate(items, { limit: 1.5, offset: 0 })).toThrow(RangeError);
  });
});

describe("request ids", () => {
  it("accepts bounded URL-safe ids only", () => {
    expect(isValidRequestId("req_12345678")).toBe(true);
    expect(isValidRequestId("short")).toBe(false);
    expect(isValidRequestId("bad id with spaces")).toBe(false);
    expect(isValidRequestId("x".repeat(65))).toBe(false);
    expect(isValidRequestId(null)).toBe(false);
  });

  it("generates unique ids", () => {
    const ids = new Set(Array.from({ length: 50 }, () => createRequestId()));
    expect(ids.size).toBe(50);
  });
});

describe("response envelope", () => {
  it("omits pagination when not supplied", () => {
    expect(buildMeta("req_12345678", "2026-12-01T00:00:00.000Z")).toEqual({
      requestId: "req_12345678",
      timestamp: "2026-12-01T00:00:00.000Z",
    });
  });

  it("wraps success and error payloads consistently", () => {
    expect(successBody({ ok: true }, { requestId: "req_12345678", timestamp: "t" })).toEqual({
      data: { ok: true },
      meta: { requestId: "req_12345678", timestamp: "t" },
    });

    expect(errorBody("BAD", "bad", "req_12345678", "t")).toEqual({
      error: { code: "BAD", message: "bad", details: [] },
      meta: { requestId: "req_12345678", timestamp: "t" },
    });
  });
});

describe("profile identity", () => {
  it("canonicalises LinkedIn URLs", () => {
    expect(canonicalizeProfileUrl("https://WWW.linkedin.com/in/Jane-Doe/?trk=abc#top")).toBe(
      "https://www.linkedin.com/in/jane-doe",
    );
  });

  it("rejects non-LinkedIn and non-profile URLs", () => {
    expect(canonicalizeProfileUrl("https://example.com/in/jane")).toBeNull();
    expect(canonicalizeProfileUrl("https://www.linkedin.com/feed/")).toBeNull();
    expect(canonicalizeProfileUrl("not a url")).toBeNull();
    expect(canonicalizeProfileUrl(null)).toBeNull();
  });

  it("prefers the canonical URL over a provider id or name", () => {
    const identity = resolveProfileIdentity({
      profileUrl: "https://www.linkedin.com/in/jane-doe",
      providerProfileId: "provider-1",
      name: "Jane Doe",
    });

    expect(identity?.kind).toBe("canonical_url");
    expect(identity?.key).toBe("url:https://www.linkedin.com/in/jane-doe");
  });

  it("falls back to a provider id", () => {
    const identity = resolveProfileIdentity({
      profileUrl: "https://example.com/in/jane",
      providerProfileId: "provider-1",
      name: "Jane Doe",
    });

    expect(identity).toEqual({
      key: "provider:provider-1",
      kind: "provider_id",
      canonicalUrl: null,
      providerId: "provider-1",
    });
  });

  it("labels a name-only identity as provisional", () => {
    const identity = resolveProfileIdentity({ name: "  Jane   Doe ", organization: "Edxso" });
    expect(identity?.kind).toBe("provisional");
    expect(identity?.key).toBe("provisional:jane doe|edxso");
  });

  it("returns null when nothing identifies the profile", () => {
    expect(resolveProfileIdentity({})).toBeNull();
    expect(resolveProfileIdentity({ name: "   " })).toBeNull();
  });

  it("deduplicates the same profile seen across posts", () => {
    const first = resolveProfileIdentity({
      profileUrl: "https://www.linkedin.com/in/jane-doe/",
    });
    const second = resolveProfileIdentity({
      profileUrl: "https://linkedin.com/in/jane-doe?trk=post",
    });

    expect(first?.key).toBe(second?.key);
  });
});
