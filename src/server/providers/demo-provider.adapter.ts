import type {
  ProviderCapabilities,
  ProviderCommenter,
  ProviderPage,
  ProviderPost,
  ProviderPostRef,
  ProviderRequestContext,
  PostQuery,
} from "../domain/interfaces/providers";

/**
 * Deterministic demonstration provider.
 *
 * Every record is visibly labelled [DEMO DATA]. This provider never makes
 * external requests, never scrapes, and never presents sample data as live
 * LinkedIn data. It is used for development, evaluation, and as a fallback
 * when no authorised provider is configured.
 *
 * Implements PostSearchProvider and CommenterSourceProvider against the
 * bundled DEMO_DATASET.
 */

import { DEMO_DATASET } from "@/lib/demo-dataset";
import type { DiscoveryDataset } from "@/lib/discovery-model";

const PROVIDER_ID = "demo-dataset";

const CAPABILITIES: ProviderCapabilities = {
  postSearch: "supported",
  commentRetrieval: "supported",
  profileEnrichment: "supported",
  pagination: "offset",
  completenessReporting: true,
  maxPageSize: 100,
};

function toProviderPost(post: DiscoveryDataset["posts"][number]): ProviderPost {
  return {
    providerPostId: post.id,
    url: post.url ?? null,
    authorName: post.author ?? null,
    authorProfileUrl: null,
    publishedAt: post.publishedAt ?? null,
    snippet: post.snippet ?? null,
  };
}

function toProviderCommenter(commenter: DiscoveryDataset["commenters"][number]): ProviderCommenter {
  return {
    providerProfileId: commenter.id,
    profileUrl: commenter.profileUrl ?? null,
    name: commenter.name ?? null,
    headline: null,
    currentRole: commenter.currentRole ?? null,
    organization: commenter.organization ?? null,
    location: commenter.location ?? null,
    commentId: null,
    commentedAt: null,
    excerpt: null,
  };
}

function matchPhrase(posts: DiscoveryDataset["posts"], phrase: string): DiscoveryDataset["posts"] {
  const lower = phrase.toLowerCase().trim();
  if (!lower) return posts;
  return posts.filter(
    (post) =>
      (post.snippet ?? "").toLowerCase().includes(lower) ||
      (post.author ?? "").toLowerCase().includes(lower) ||
      (post.phrase ?? "").toLowerCase().includes(lower),
  );
}

function paginate<T>(
  items: readonly T[],
  limit: number,
  offset: number,
): { items: T[]; nextCursor: string | null; hasMore: boolean } {
  const start = offset;
  const end = Math.min(offset + limit, items.length);
  const pageItems = items.slice(start, end);
  return {
    items: pageItems,
    nextCursor: end < items.length ? String(end) : null,
    hasMore: end < items.length,
  };
}

export class DemoProviderAdapter {
  readonly id = PROVIDER_ID;
  readonly capabilities = CAPABILITIES;

  private readonly dataset: DiscoveryDataset;

  constructor() {
    this.dataset = DEMO_DATASET;
  }

  async searchPosts(
    query: PostQuery,
    context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderPost>> {
    // context.signal is respected by callers; this provider performs no I/O.
    void context;

    const matched = matchPhrase(this.dataset.posts, query.phrase);
    const limit = Math.min(query.limit, 5); // Prompt 05: up to five qualifying posts
    const offset = 0; // Demo provider is deterministic; offset-based paging available

    const { items, nextCursor, hasMore } = paginate(matched, limit, offset);

    return {
      items: items.map(toProviderPost),
      nextCursor,
      hasMore,
      retrievedCount: items.length,
      totalAvailable: matched.length,
      completeness: items.length >= matched.length ? "complete" : "partial",
      warnings: [
        "[DEMO DATA] All records are fictitious demonstration data. Never present as live LinkedIn results.",
      ],
    };
  }

  async listCommenters(
    post: ProviderPostRef,
    context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderCommenter>> {
    void context;

    const postCommenters = this.dataset.commenters.filter((c) =>
      this.dataset.relationships.some(
        (r) => r.postId === post.providerPostId && r.commenterId === c.id,
      ),
    );

    const { items, nextCursor, hasMore } = paginate(postCommenters, 50, 0);

    return {
      items: items.map(toProviderCommenter),
      nextCursor,
      hasMore,
      retrievedCount: items.length,
      totalAvailable: postCommenters.length,
      completeness: items.length >= postCommenters.length ? "complete" : "partial",
      warnings: ["[DEMO DATA] All commenter records are fictitious demonstration data."],
    };
  }

  /**
   * Return the full demo dataset for import/preview purposes.
   * Clearly labelled as demonstration data.
   */
  getDataset(): DiscoveryDataset {
    return this.dataset;
  }

  /**
   * Verify that the demo provider is available. Always true (no external dependency).
   */
  async verify(): Promise<{ verified: boolean; message: string }> {
    return {
      verified: true,
      message: "Demo provider available. All records are labelled [DEMO DATA].",
    };
  }
}
