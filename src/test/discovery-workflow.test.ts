import { describe, expect, it } from "vitest";
import { discoveryService } from "@/lib/discovery-api";
import { postsForCommenter, relationshipsForPost } from "@/lib/discovery-model";
import { DEMO_DATASET } from "@/lib/demo-dataset";

describe("EDXSO Discovery Workflow & Traceability", () => {
  it("initializes demo run with 5 posts, 12 commenters, and complete 6-stage pipeline", () => {
    const run = discoveryService.createRun({
      phrase: "K12 B2B Sales",
      source: "demo-dataset",
      sourceUrls: [],
      dataset: null,
    });

    expect(run.postsCount).toBe(5);
    expect(run.commentersCount).toBe(12);
    expect(run.relationshipCount).toBe(23);
    expect(run.status).toBe("complete");
    expect(run.stages).toHaveLength(6);
    expect(run.stages.every((s) => s.status === "completed")).toBe(true);
    expect(run.logs && run.logs.length).toBeGreaterThanOrEqual(5);
  });

  it("preserves bidirectional traceability between posts and commenters", () => {
    // Check that post 1 commenters link back to post 1
    const post1Commenters = relationshipsForPost(DEMO_DATASET, "demo-post-1");
    expect(post1Commenters.length).toBeGreaterThan(0);

    const firstCommenter = post1Commenters[0];
    expect(firstCommenter).toBeDefined();
    if (!firstCommenter) throw new Error("Expected at least one commenter on demo post 1.");
    const firstCommenterPosts = postsForCommenter(DEMO_DATASET, firstCommenter.id);
    expect(firstCommenterPosts.some((p) => p.id === "demo-post-1")).toBe(true);
  });

  it("exports valid JSON with full relationship records", () => {
    const jsonStr = discoveryService.exportJson(DEMO_DATASET);
    const parsed = JSON.parse(jsonStr) as {
      posts: unknown[];
      commenters: unknown[];
      relationships: unknown[];
    };

    expect(parsed.posts).toHaveLength(5);
    expect(parsed.commenters).toHaveLength(12);
    expect(parsed.relationships).toHaveLength(23);
  });

  it("exports valid CSV preserving post-to-commenter rows", () => {
    const csvStr = discoveryService.exportCsv(DEMO_DATASET);
    const lines = csvStr.split(/\r?\n/).filter(Boolean);

    // Header + 23 relationships = 24 lines
    expect(lines.length).toBe(24);
    expect(lines[0]).toContain("recordType");
    expect(lines[1]).toContain("relationship");
  });
});
