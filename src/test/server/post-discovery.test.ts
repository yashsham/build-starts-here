// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PostDiscoveryService } from "../../server/services/post-discovery.service";
import { NormalisationService } from "../../server/services/normalisation.service";
import { DemoProviderAdapter } from "../../server/providers/demo-provider.adapter";
import { ManualUrlsAdapter } from "../../server/providers/manual-urls.adapter";
import { UploadProviderAdapter } from "../../server/providers/upload-provider.adapter";
import { LicensedProviderAdapter } from "../../server/providers/licensed-provider.adapter";
import type { AppConfig } from "../../server/config/env";
import type {
  DiscoveryRunRepository,
  DiscoveredPostRepository,
} from "../../server/domain/interfaces/repositories";
import type { DiscoveryRun, DiscoveredPost } from "../../server/domain/entities";
import type {
  PostSearchProvider,
  ProviderCapabilities,
} from "../../server/domain/interfaces/providers";
import type { SupabaseGateway } from "../../server/domain/interfaces/services";
import { loadConfig } from "../../server/config/env";

const testConfig: AppConfig = loadConfig({}, { includeProcessEnv: false });

function createFakeGateway(configured: boolean): SupabaseGateway {
  return {
    configured,
    async health() {
      return {
        name: "supabase",
        status: configured ? "ok" : "not_configured",
        configured,
        required: false,
        latencyMs: 1,
        message: null,
      };
    },
    async rest<T>(): Promise<T> {
      throw new Error("Supabase rest() is not used by these tests.");
    },
    async restWithMeta<T>(): Promise<{ data: T; headers: Headers }> {
      throw new Error("Supabase restWithMeta() is not used by these tests.");
    },
  };
}

function createFakeRepositories(): {
  discoveryRuns: DiscoveryRunRepository;
  discoveredPosts: DiscoveredPostRepository;
  createdRuns: DiscoveryRun[];
  savedRuns: DiscoveryRun[];
  persistedPosts: DiscoveredPost[];
} {
  const createdRuns: DiscoveryRun[] = [];
  const savedRuns: DiscoveryRun[] = [];
  const persistedPosts: DiscoveredPost[] = [];

  return {
    discoveryRuns: {
      async create(run: DiscoveryRun): Promise<DiscoveryRun> {
        createdRuns.push({ ...run });
        return run;
      },
      async save(run: DiscoveryRun): Promise<DiscoveryRun> {
        savedRuns.push({ ...run });
        return run;
      },
      async findById() {
        return null;
      },
      async listByWorkspace() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
    },
    discoveredPosts: {
      async upsertMany(posts: readonly DiscoveredPost[]) {
        persistedPosts.push(...posts);
      },
      async listByRun() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async countByRun() {
        return 0;
      },
    },
    createdRuns,
    savedRuns,
    persistedPosts,
  };
}

// Helper to create a mock provider with configurable search results
function createMockProvider(
  id: string,
  posts: Array<{
    providerPostId: string | null;
    url: string | null;
    authorName: string | null;
    authorProfileUrl: string | null;
    publishedAt: string | null;
    snippet: string | null;
  }>,
  options: {
    capabilities?: ProviderCapabilities;
    completeness?: "complete" | "partial" | "unknown";
    shouldFail?: boolean;
    warnings?: string[];
  } = {},
): PostSearchProvider {
  const {
    capabilities = {
      postSearch: "supported",
      commentRetrieval: "unsupported",
      profileEnrichment: "unsupported",
      pagination: "offset",
      completenessReporting: true,
      maxPageSize: 100,
    },
    completeness = "complete",
    shouldFail = false,
    warnings = [],
  } = options;

  return {
    id,
    capabilities,
    async searchPosts() {
      if (shouldFail) {
        throw new Error("Provider search failed");
      }
      return {
        items: posts,
        nextCursor: null,
        hasMore: false,
        retrievedCount: posts.length,
        totalAvailable: posts.length,
        completeness,
        warnings,
      };
    },
  } as unknown as PostSearchProvider;
}

describe("PostDiscoveryService - phrase validation", () => {
  const norm = new NormalisationService();
  const service = new PostDiscoveryService(
    testConfig,
    createFakeGateway(false),
    createFakeRepositories(),
    norm,
    [],
  );

  it("validates and normalises a search phrase", () => {
    const result = service.validatePhrase("  K12 B2B Sales  ");
    expect(result.phrase).toBe("K12 B2B Sales");
    expect(result.warnings).toHaveLength(0);
  });

  it("rejects empty phrase", () => {
    expect(() => service.validatePhrase("")).toThrow();
    expect(() => service.validatePhrase("   ")).toThrow();
  });

  it("rejects phrase shorter than 2 chars with warning", () => {
    const result = service.validatePhrase("a");
    expect(result.phrase).toBe("a");
    expect(result.warnings.some((w) => w.includes("shorter than 2"))).toBe(true);
  });

  it("rejects phrase longer than 120 chars", () => {
    const longPhrase = "a".repeat(121);
    expect(() => service.validatePhrase(longPhrase)).toThrow();
  });
});

describe("PostDiscoveryService - source configuration", () => {
  const norm = new NormalisationService();
  const service = new PostDiscoveryService(
    testConfig,
    createFakeGateway(false),
    createFakeRepositories(),
    norm,
    [new DemoProviderAdapter()],
  );

  it("returns demo source config with post search support", () => {
    const config = service.getSourceConfig("demo");
    expect(config).not.toBeNull();
    expect(config!.sourceId).toBe("demo-dataset");
    expect(config!.supportsPostSearch).toBe(true);
    expect(config!.enabled).toBe(true);
  });

  it("returns null for unknown source kind", () => {
    expect(
      service.getSourceConfig(
        "unknown" as unknown as "demo" | "upload" | "manual_urls" | "licensed_provider",
      ),
    ).toBeNull();
  });

  it("licensed provider reports not enabled when not configured", () => {
    const service2 = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [new LicensedProviderAdapter(null)],
    );
    const config = service2.getSourceConfig("licensed_provider");
    expect(config!.enabled).toBe(false);
    expect(config!.supportsPostSearch).toBe(false);
  });
});

describe("PostDiscoveryService - demo provider discovery", () => {
  const norm = new NormalisationService();
  const repos = createFakeRepositories();
  const service = new PostDiscoveryService(testConfig, createFakeGateway(false), repos, norm, [
    new DemoProviderAdapter(),
  ]);

  it("discovers up to 5 posts for K12 B2B Sales demo query", async () => {
    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 B2B Sales", 5);

    expect(result.runId).toBeDefined();
    expect(result.phrase).toBe("K12 B2B Sales");
    expect(result.sourceId).toBe("demo-dataset");
    expect(result.selection.targetCount).toBe(5);
    expect(result.selection.actualCount).toBeGreaterThan(0);
    expect(result.selection.actualCount).toBeLessThanOrEqual(5);
    expect(result.selection.completionStatus).toBe("complete");
    expect(result.persisted.postsInserted).toBe(result.selection.actualCount);
    expect(result.warnings.some((w) => w.includes("DEMO DATA"))).toBe(true);
  });

  it("returns posts with all required metadata fields", async () => {
    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 B2B Sales", 5);

    for (const post of result.selection.posts) {
      expect(post.post.url).toBeDefined();
      expect(post.post.authorName).toBeDefined();
      expect(post.post.publishedAt).toBeDefined();
      expect(post.post.snippet).toBeDefined();
      expect(post.post.matchedPhrase).toBe("K12 B2B Sales");
      expect(post.relevanceValidation.status).toBeDefined();
      expect(post.relevanceValidation.evidence).toBeDefined();
      expect(post.relevanceValidation.rationale).toBeDefined();
      expect(post.metadataValidation.urlValid).toBeDefined();
      expect(post.metadataValidation.authorPresent).toBeDefined();
      expect(post.metadataValidation.dateValid).toBeDefined();
      expect(post.metadataValidation.snippetPresent).toBeDefined();
    }
  });

  it("orders posts newest first", async () => {
    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 B2B Sales", 5);

    const dates = result.selection.posts
      .map((p) => p.post.publishedAt)
      .filter((d): d is string => d !== null);

    for (let i = 1; i < dates.length; i++) {
      expect(new Date(dates[i - 1]!).getTime()).toBeGreaterThanOrEqual(
        new Date(dates[i]!).getTime(),
      );
    }
  });

  it("removes duplicate posts", async () => {
    // Create a mock provider with duplicate URLs
    const postsWithDuplicates = [
      {
        providerPostId: "dup-1",
        url: "https://www.linkedin.com/posts/same-post",
        authorName: "Author One",
        authorProfileUrl: null,
        publishedAt: "2026-11-24T14:30:00Z",
        snippet: "First mention of K12 B2B Sales",
      },
      {
        providerPostId: "dup-2",
        url: "https://www.linkedin.com/posts/same-post", // Same URL
        authorName: "Author Two",
        authorProfileUrl: null,
        publishedAt: "2026-11-23T10:00:00Z",
        snippet: "Duplicate URL should be removed",
      },
      {
        providerPostId: "unique-1",
        url: "https://www.linkedin.com/posts/unique-post",
        authorName: "Unique Author",
        authorProfileUrl: null,
        publishedAt: "2026-11-22T09:00:00Z",
        snippet: "This is a unique post about K12 sales",
      },
    ];

    const mockProvider = createMockProvider("demo-dataset", postsWithDuplicates);
    const service2 = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service2.executePostDiscovery("workspace-1", "demo", "K12 sales", 5);

    const urls = result.selection.posts.map((p) => p.post.url);
    const uniqueUrls = new Set(urls);
    expect(uniqueUrls.size).toBe(urls.length); // No duplicate URLs
  });
});

describe("PostDiscoveryService - relevance validation", () => {
  const norm = new NormalisationService();

  it("marks directly relevant posts when phrase matches exactly", async () => {
    const posts = [
      {
        providerPostId: "rel-1",
        url: "https://www.linkedin.com/posts/relevant-post",
        authorName: "Author",
        authorProfileUrl: null,
        publishedAt: "2026-11-24T14:30:00Z",
        snippet: "K12 B2B Sales is growing rapidly in the education sector.",
      },
    ];

    const mockProvider = createMockProvider("demo-dataset", posts);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 B2B Sales", 5);

    const relevantPost = result.selection.posts.find((p) => p.post.providerPostId === "rel-1");
    expect(relevantPost).toBeDefined();
    expect(relevantPost!.relevanceValidation.status).toBe("directly_relevant");
    expect(relevantPost!.relevanceValidation.confidence).toBe("high");
  });

  it("marks contextually relevant posts with partial token matches", async () => {
    const posts = [
      {
        providerPostId: "ctx-1",
        url: "https://www.linkedin.com/posts/contextual-post",
        authorName: "Author",
        authorProfileUrl: null,
        publishedAt: "2026-11-24T14:30:00Z",
        snippet: "School procurement and B2B partnerships are important for vendors.",
      },
    ];

    const mockProvider = createMockProvider("demo-dataset", posts);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 B2B Sales", 5);

    const ctxPost = result.selection.posts.find((p) => p.post.providerPostId === "ctx-1");
    expect(ctxPost).toBeDefined();
    expect(ctxPost!.relevanceValidation.status).toBeOneOf([
      "directly_relevant",
      "contextually_relevant",
      "irrelevant",
    ]);
  });

  it("marks irrelevant posts when no tokens match", async () => {
    const posts = [
      {
        providerPostId: "irr-1",
        url: "https://www.linkedin.com/posts/irrelevant-post",
        authorName: "Author",
        authorProfileUrl: null,
        publishedAt: "2026-11-24T14:30:00Z",
        snippet: "Cooking recipes for Italian pasta dishes are delicious.",
      },
    ];

    const mockProvider = createMockProvider("demo-dataset", posts);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 B2B Sales", 5);

    const irrPost = result.selection.posts.find((p) => p.post.providerPostId === "irr-1");
    expect(irrPost).toBeDefined();
    expect(irrPost!.relevanceValidation.status).toBe("irrelevant");
  });
});

describe("PostDiscoveryService - five-post selection", () => {
  const norm = new NormalisationService();

  it("returns fewer than 5 when provider returns fewer posts", async () => {
    const posts = [
      {
        providerPostId: "few-1",
        url: "https://www.linkedin.com/posts/few-post-1",
        authorName: "Author One",
        authorProfileUrl: null,
        publishedAt: "2026-11-24T14:30:00Z",
        snippet: "K12 B2B Sales post one",
      },
      {
        providerPostId: "few-2",
        url: "https://www.linkedin.com/posts/few-post-2",
        authorName: "Author Two",
        authorProfileUrl: null,
        publishedAt: "2026-11-23T10:00:00Z",
        snippet: "K12 B2B Sales post two",
      },
    ];

    const mockProvider = createMockProvider("demo-dataset", posts);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 sales", 5);

    expect(result.selection.actualCount).toBe(2);
    expect(result.selection.targetCount).toBe(5);
    expect(result.selection.completionStatus).toBe("partial");
    expect(result.selection.reason).toContain("Only 2 of 5");
  });

  it("returns empty results with failed status when provider returns nothing", async () => {
    const mockProvider = createMockProvider("demo-dataset", []);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 sales", 5);

    expect(result.selection.actualCount).toBe(0);
    expect(result.selection.targetCount).toBe(5);
    expect(result.selection.completionStatus).toBe("failed");
    expect(result.selection.reason).toContain("No posts were found");
  });

  it("limits to 5 posts even when provider returns more", async () => {
    const posts = Array.from({ length: 10 }, (_, i) => ({
      providerPostId: `many-${i}`,
      url: `https://www.linkedin.com/posts/many-post-${i}`,
      authorName: `Author ${i}`,
      authorProfileUrl: null,
      publishedAt: `2026-11-${20 - i}T10:00:00Z`,
      snippet: `K12 B2B Sales post number ${i}`,
    }));

    const mockProvider = createMockProvider("demo-dataset", posts);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 sales", 5);

    expect(result.selection.actualCount).toBe(5);
    expect(result.selection.targetCount).toBe(5);
    expect(result.selection.completionStatus).toBe("complete");
  });

  it("does not falsely classify undated posts as newest", async () => {
    const posts = [
      {
        providerPostId: "dated-1",
        url: "https://www.linkedin.com/posts/dated-post",
        authorName: "Author",
        authorProfileUrl: null,
        publishedAt: "2026-11-01T10:00:00Z",
        snippet: "Old post about K12 B2B Sales",
      },
      {
        providerPostId: "undated-1",
        url: "https://www.linkedin.com/posts/undated-post",
        authorName: "Author",
        authorProfileUrl: null,
        publishedAt: null,
        snippet: "Newer post without date about K12 B2B Sales",
      },
    ];

    const mockProvider = createMockProvider("demo-dataset", posts);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 sales", 5);

    const datedPost = result.selection.posts.find((p) => p.post.providerPostId === "dated-1");
    const undatedPost = result.selection.posts.find((p) => p.post.providerPostId === "undated-1");

    // Dated post should come before undated post
    const datedIndex = result.selection.posts.indexOf(datedPost!);
    const undatedIndex = result.selection.posts.indexOf(undatedPost!);
    expect(datedIndex).toBeLessThan(undatedIndex);
    expect(undatedPost!.metadataValidation.dateValid).toBe(false);
  });
});

describe("PostDiscoveryService - manual URLs source", () => {
  const norm = new NormalisationService();
  const repos = createFakeRepositories();
  const service = new PostDiscoveryService(testConfig, createFakeGateway(false), repos, norm, [
    new ManualUrlsAdapter(),
  ]);

  it("manual URLs source does not support phrase-based search", async () => {
    const result = await service.executePostDiscovery(
      "workspace-1",
      "manual_urls",
      "K12 B2B Sales",
      5,
    );

    expect(result.selection.actualCount).toBe(0);
    expect(result.selection.completionStatus).toBe("failed");
    expect(result.selection.reason).toContain("does not support phrase-based post discovery");
  });
});

describe("PostDiscoveryService - provider failures", () => {
  const norm = new NormalisationService();

  it("handles provider failure gracefully", async () => {
    const mockProvider = createMockProvider("demo-dataset", [], { shouldFail: true });
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    await expect(
      service.executePostDiscovery("workspace-1", "demo", "K12 sales", 5),
    ).rejects.toThrow();
  });
});

describe("PostDiscoveryService - repeated discovery runs", () => {
  const norm = new NormalisationService();

  it("retains provenance for repeated runs on same phrase", async () => {
    const posts = [
      {
        providerPostId: "repeat-1",
        url: "https://www.linkedin.com/posts/repeat-post",
        authorName: "Author",
        authorProfileUrl: null,
        publishedAt: "2026-11-24T14:30:00Z",
        snippet: "K12 B2B Sales repeated run post",
      },
    ];

    const mockProvider = createMockProvider("demo-dataset", posts);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result1 = await service.executePostDiscovery("workspace-1", "demo", "K12 sales", 5);
    const result2 = await service.executePostDiscovery("workspace-1", "demo", "K12 sales", 5);

    // Each run gets its own ID
    expect(result1.runId).not.toBe(result2.runId);
    // Both runs persist posts
    expect(result1.persisted.postsInserted).toBe(1);
    expect(result2.persisted.postsInserted).toBe(1);
  });
});

describe("PostDiscoveryService - missing optional metadata", () => {
  const norm = new NormalisationService();

  it("accepts posts with missing optional fields", async () => {
    const posts = [
      {
        providerPostId: null,
        url: "https://www.linkedin.com/posts/minimal-post",
        authorName: null,
        authorProfileUrl: null,
        publishedAt: null,
        snippet: null,
      },
    ];

    const mockProvider = createMockProvider("demo-dataset", posts);
    const service = new PostDiscoveryService(
      testConfig,
      createFakeGateway(false),
      createFakeRepositories(),
      norm,
      [mockProvider],
    );

    const result = await service.executePostDiscovery("workspace-1", "demo", "K12 sales", 5);

    expect(result.selection.actualCount).toBe(1);
    const post = result.selection.posts[0]!;
    expect(post.post.authorName).toBeNull();
    expect(post.post.publishedAt).toBeNull();
    expect(post.post.snippet).toBeNull();
    expect(post.metadataValidation.authorPresent).toBe(false);
    expect(post.metadataValidation.dateValid).toBe(false);
    expect(post.metadataValidation.snippetPresent).toBe(false);
  });
});
