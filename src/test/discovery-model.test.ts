import { describe, expect, it } from "vitest";

import { normalizeDataset } from "@/lib/discovery-model";

describe("discovery data traceability", () => {
  it("deduplicates profiles while preserving every post relationship", () => {
    const dataset = normalizeDataset({
      posts: [
        { id: "post-a", url: "https://www.linkedin.com/posts/example-a" },
        { id: "post-b", url: "https://www.linkedin.com/posts/example-b" },
      ],
      commenters: [
        {
          id: "profile-a1",
          name: "Test Profile",
          profileUrl: "https://www.linkedin.com/in/test-profile",
          postIds: ["post-a"],
        },
        {
          id: "profile-a2",
          name: "Test Profile",
          profileUrl: "https://www.linkedin.com/in/test-profile",
          postIds: ["post-b"],
        },
      ],
    });

    expect(dataset.commenters).toHaveLength(1);
    expect(dataset.relationships).toEqual([
      { postId: "post-a", commenterId: "profile-a1" },
      { postId: "post-b", commenterId: "profile-a1" },
    ]);
  });

  it("does not assign a score when the source has no score", () => {
    const dataset = normalizeDataset({
      posts: [{ id: "post-a", url: "https://www.linkedin.com/posts/example-a" }],
      commenters: [{ id: "profile-a", name: "Test Profile", postIds: ["post-a"] }],
    });

    expect(dataset.commenters[0]?.relevanceScore).toBeNull();
  });
});
