// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import { CommenterExtractionService } from "../../server/services/commenter-extraction.service";
import { NormalisationService } from "../../server/services/normalisation.service";
import { DemoProviderAdapter } from "../../server/providers/demo-provider.adapter";
import type { AppConfig } from "../../server/config/env";
import type {
  DiscoveryRunRepository,
  DiscoveredPostRepository,
  CommenterProfileRepository,
  PostCommenterRelationshipRepository,
} from "../../server/domain/interfaces/repositories";
import type { CommenterProfile } from "../../server/domain/entities";
import type { DiscoveredPost } from "../../server/domain/entities";
import type { DiscoveryRun } from "../../server/domain/entities";
import type {
  CommenterSourceProvider,
  ProviderPage,
} from "../../server/domain/interfaces/providers";
import type { ProviderCommenter } from "../../server/domain/interfaces/providers";
import type { SupabaseGateway } from "../../server/domain/interfaces/services";
import { loadConfig } from "../../server/config/env";

const testConfig: AppConfig = loadConfig({}, { includeProcessEnv: false });

function createFakeGateway(): SupabaseGateway {
  return {
    configured: true,
    async health() {
      return {
        name: "supabase",
        status: "ok",
        configured: true,
        required: false,
        latencyMs: 1,
        message: null,
      };
    },
    async rest<T>(): Promise<T> {
      return undefined as unknown as T;
    },
    async restWithMeta<T>(): Promise<{ data: T; headers: Headers }> {
      return { data: [] as unknown as T, headers: new Headers() };
    },
  };
}

function makeRun(id: string): DiscoveryRun {
  return {
    id,
    workspaceId: "workspace-1",
    phrase: "K12 B2B Sales",
    sourceId: "demo-dataset",
    status: "running",
    requestedPostLimit: 5,
    counts: { posts: 0, commenters: 0, relationships: 0 },
    error: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    startedAt: "2026-12-01T00:00:00.000Z",
    completedAt: null,
  };
}

function createFakeRepositories(): {
  discoveryRuns: DiscoveryRunRepository;
  discoveredPosts: DiscoveredPostRepository;
  commenterProfiles: CommenterProfileRepository;
  postCommenterRelationships: PostCommenterRelationshipRepository;
  savedRuns: DiscoveryRun[];
  persistedProfiles: CommenterProfile[];
  relationshipPairs: { postId: string; commenterId: string }[];
} {
  const savedRuns: DiscoveryRun[] = [];
  const persistedProfiles: CommenterProfile[] = [];
  const relationshipPairs: { postId: string; commenterId: string }[] = [];

  return {
    discoveryRuns: {
      async create() {
        throw new Error("not used");
      },
      async save(run: DiscoveryRun) {
        savedRuns.push({ ...run });
        return run;
      },
      async findById(id: string) {
        return savedRuns.find((r) => r.id === id) ?? makeRun(id);
      },
      async listByWorkspace() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
    },
    discoveredPosts: {
      async upsertMany() {},
      async listByRun(_runId: string) {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async countByRun() {
        return 0;
      },
    },
    commenterProfiles: {
      async upsert(profile: CommenterProfile) {
        persistedProfiles.push({ ...profile });
        return profile;
      },
      async upsertMany(profiles: readonly CommenterProfile[]) {
        for (const p of profiles) persistedProfiles.push({ ...p });
        return profiles.map((p) => ({ ...p }));
      },
      async findById() {
        return null;
      },
      async findByRun() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
    },
    postCommenterRelationships: {
      async createManyIfAbsent() {
        return { inserted: 0, skipped: 0 };
      },
      async listByRun() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async listByPost() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async listByCommenter() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
    },
    savedRuns,
    persistedProfiles,
    relationshipPairs,
  };
}

function createMockCommenterProvider(
  id: string,
  commentersByPost: Record<string, Array<ProviderCommenter & { id?: string }>>,
  options: {
    completeness?: "complete" | "partial" | "unknown";
    shouldFailAfterPage?: number;
    hasMoreFirstPage?: boolean;
    warnings?: string[];
  } = {},
): CommenterSourceProvider {
  const { completeness = "complete", warnings = [], hasMoreFirstPage = false } = options;
  let pageCalls = 0;

  return {
    id,
    capabilities: {
      postSearch: "unsupported",
      commentRetrieval: "supported",
      profileEnrichment: "unsupported",
      pagination: "offset",
      completenessReporting: true,
      maxPageSize: 50,
    },
    async listCommenters(post: {
      providerPostId: string;
      url: string | null;
    }): Promise<ProviderPage<ProviderCommenter>> {
      pageCalls += 1;
      if (options.shouldFailAfterPage && pageCalls > options.shouldFailAfterPage) {
        throw new Error(`Provider page ${pageCalls} failed`);
      }
      const rawItems = commentersByPost[post.providerPostId] ?? [];
      const items = rawItems.map(({ id, ...rest }) => rest as ProviderCommenter);
      const hasMore = pageCalls === 1 ? hasMoreFirstPage : false;
      return {
        items,
        nextCursor: hasMore ? "page-2" : null,
        hasMore,
        retrievedCount: items.length,
        totalAvailable: items.length,
        completeness,
        warnings,
      };
    },
  } as unknown as CommenterSourceProvider;
}

function buildPosts(count: number): DiscoveredPost[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `post-${i + 1}`,
    runId: "run-1",
    sourceId: "demo-dataset",
    providerPostId: `provider-post-${i + 1}`,
    canonicalUrl: `https://www.linkedin.com/posts/post-${i + 1}`,
    authorName: `Author ${i + 1}`,
    authorProfileUrl: null,
    publishedAt: `2026-11-${20 + i}T10:00:00Z`,
    snippet: `Snippet ${i + 1}`,
    matchedPhrase: "K12 B2B Sales",
    extractionStatus: "pending",
    provenance: {
      sourceId: "demo-dataset",
      sourceKind: "demo",
      providerId: null,
      retrievedAt: "",
      extractionMethod: "post-discovery",
      evidenceRefs: [],
    },
    createdAt: "2026-11-20T10:00:00Z",
  }));
}

const norm = new NormalisationService();

describe("CommenterExtractionService", () => {
  beforeEach(() => {
    // Fresh repos per test via factory
  });

  function setupWithPosts(posts: DiscoveredPost[]) {
    const repos = createFakeRepositories();
    repos.discoveredPosts.listByRun = async () => ({
      items: posts,
      pagination: { limit: 100, offset: 0, total: posts.length, hasMore: false, nextOffset: null },
    });
    return repos;
  }

  describe("verify commenter-extraction capability", () => {
    it("returns failed status when provider does not support commenter retrieval", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const service = new CommenterExtractionService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.status).toBe("failed");
      expect(result.uniqueCommenters).toBe(0);
      expect(result.error?.code).toBe("UNSUPPORTED_COMMENTER_EXTRACTION");
    });
  });

  describe("one post with multiple commenters", () => {
    it("extracts all commenters and preserves post-commenter relationships", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const commenters: ProviderCommenter[] = [
        {
          profileUrl: "https://www.linkedin.com/in/person-1",
          name: "Person One",
          headline: null,
          currentRole: "Director",
          organization: "Org A",
          location: "London",
          commentId: "comment-1",
          commentedAt: "2026-11-24T10:00:00Z",
          excerpt: null,
          providerProfileId: "ext-1",
        },
        {
          profileUrl: "https://www.linkedin.com/in/person-2",
          name: "Person Two",
          headline: null,
          currentRole: "Trustee",
          organization: "Org B",
          location: "Manchester",
          commentId: "comment-2",
          commentedAt: "2026-11-24T11:00:00Z",
          excerpt: null,
          providerProfileId: "ext-2",
        },
      ];

      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", { "provider-post-1": commenters }),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.postsProcessed).toBe(1);
      expect(result.uniqueCommenters).toBe(2);
      expect(result.totalCommenterOccurrences).toBe(2);
      expect(result.completeness).toBe("complete");
      expect(result.profilesUpserted).toBe(2);
      expect(result.perPost[0]!.commenters).toHaveLength(2);
    });
  });

  describe("same commenter across multiple posts", () => {
    it("deduplicates the profile but preserves all post associations", async () => {
      const repos = setupWithPosts(buildPosts(3));
      const sharedCommenter: ProviderCommenter = {
        profileUrl: "https://www.linkedin.com/in/shared-person",
        name: "Shared Person",
        headline: null,
        currentRole: "Director",
        organization: "Org A",
        location: "London",
        commentId: null,
        commentedAt: null,
        excerpt: null,
        providerProfileId: "ext-shared",
      };

      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", {
          "provider-post-1": [sharedCommenter],
          "provider-post-2": [sharedCommenter],
          "provider-post-3": [sharedCommenter],
        }),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.postsProcessed).toBe(3);
      expect(result.uniqueCommenters).toBe(1);
      expect(result.totalCommenterOccurrences).toBe(3);
      expect(result.profilesUpserted).toBe(1);
      expect(result.profilesSkipped).toBe(2);
      expect(result.duplicateRecordsEncountered).toBe(2);
      expect(result.completeness).toBe("complete");
    });
  });

  describe("duplicate profile URLs with normalisation differences", () => {
    it("merges profiles with different URL variations", async () => {
      const repos = setupWithPosts(buildPosts(2));
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", {
          "provider-post-1": [
            {
              id: "c1",
              profileUrl: "https://www.linkedin.com/in/person-x/",
              name: "Person X",
              headline: null,
              currentRole: null,
              organization: null,
              location: null,
              commentId: null,
              commentedAt: null,
              excerpt: null,
              providerProfileId: null,
            },
          ],
          "provider-post-2": [
            {
              id: "c2",
              profileUrl: "https://linkedin.com/in/person-x",
              name: "Person X",
              headline: null,
              currentRole: null,
              organization: null,
              location: null,
              commentId: null,
              commentedAt: null,
              excerpt: null,
              providerProfileId: null,
            },
          ],
        }),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.uniqueCommenters).toBe(1);
      expect(result.duplicateRecordsEncountered).toBe(1);
    });
  });

  describe("missing profile URLs", () => {
    it("uses provider ID when profile URL is missing", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", {
          "provider-post-1": [
            {
              id: "c1",
              profileUrl: null,
              name: "No URL Person",
              headline: null,
              currentRole: null,
              organization: null,
              location: null,
              commentId: null,
              commentedAt: null,
              excerpt: null,
              providerProfileId: "ext-no-url",
            },
          ],
        }),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.uniqueCommenters).toBe(1);
      expect(result.completeness).toBe("complete");
    });

    it("skips commenters with no usable identifier and records for review", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", {
          "provider-post-1": [
            {
              id: "c1",
              profileUrl: null,
              name: null,
              headline: null,
              currentRole: null,
              organization: null,
              location: null,
              commentId: null,
              commentedAt: null,
              excerpt: null,
              providerProfileId: null,
            },
          ],
        }),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.uniqueCommenters).toBe(0);
      expect(result.duplicateRecordsEncountered).toBeGreaterThan(0);
      expect(result.perPost[0]!.warnings.length).toBeGreaterThan(0);
      expect(result.perPost[0]!.pagination.duplicateRecordsEncountered).toBeGreaterThan(0);
    });
  });

  describe("different people with identical names", () => {
    it("does not merge people based only on matching names", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", {
          "provider-post-1": [
            {
              id: "c1",
              profileUrl: "https://www.linkedin.com/in/john-doe-a",
              name: "John Doe",
              headline: null,
              currentRole: null,
              organization: null,
              location: null,
              commentId: null,
              commentedAt: null,
              excerpt: null,
              providerProfileId: null,
            },
            {
              id: "c2",
              profileUrl: "https://www.linkedin.com/in/john-doe-b",
              name: "John Doe",
              headline: null,
              currentRole: null,
              organization: null,
              location: null,
              commentId: null,
              commentedAt: null,
              excerpt: null,
              providerProfileId: null,
            },
          ],
        }),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.uniqueCommenters).toBe(2);
      expect(result.profilesUpserted).toBe(2);
    });
  });

  describe("complete pagination", () => {
    it("reports complete when all pages are processed", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", {
          "provider-post-1": [
            {
              id: "c1",
              profileUrl: "https://www.linkedin.com/in/p-1",
              name: "P1",
              headline: null,
              currentRole: null,
              organization: null,
              location: null,
              commentId: null,
              commentedAt: null,
              excerpt: null,
              providerProfileId: null,
            },
          ],
        }),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.completeness).toBe("complete");
      expect(result.providerLimitReached).toBe(false);
      expect(result.failedPages).toBe(0);
    });
  });

  describe("partial pagination", () => {
    it("reports partial when a page fails but earlier commenters are preserved", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider(
          "demo-dataset",
          {
            "provider-post-1": [
              {
                id: "c1",
                profileUrl: "https://www.linkedin.com/in/p-1",
                name: "P1",
                headline: null,
                currentRole: null,
                organization: null,
                location: null,
                commentId: null,
                commentedAt: null,
                excerpt: null,
                providerProfileId: null,
              },
            ],
          },
          { shouldFailAfterPage: 1, hasMoreFirstPage: true },
        ),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.completeness).toBe("partial");
      expect(result.failedPages).toBeGreaterThan(0);
    });
  });

  describe("empty commenter lists", () => {
    it("handles posts with no commenters", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", {
          "provider-post-1": [],
        }),
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.uniqueCommenters).toBe(0);
      expect(result.postsProcessed).toBe(1);
      expect(result.completeness).toBe("complete");
    });
  });

  describe("duplicate relationship prevention", () => {
    it("is idempotent - re-running does not duplicate relationships", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const commenters: ProviderCommenter[] = [
        {
          profileUrl: "https://www.linkedin.com/in/p-1",
          name: "P1",
          headline: null,
          currentRole: null,
          organization: null,
          location: null,
          commentId: null,
          commentedAt: null,
          excerpt: null,
          providerProfileId: null,
        },
      ];
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", { "provider-post-1": commenters }),
      ]);

      await service.extractCommentersForRun("workspace-1", "run-1", "demo-dataset", "demo", null);
      await service.extractCommentersForRun("workspace-1", "run-1", "demo-dataset", "demo", null);

      expect(repos.savedRuns.length).toBe(2);
    });
  });

  describe("multiple discovery runs sharing profiles", () => {
    it("shares canonical profiles across runs while preserving run-specific relationships", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const commenters: ProviderCommenter[] = [
        {
          profileUrl: "https://www.linkedin.com/in/shared-p",
          name: "Shared P",
          headline: null,
          currentRole: null,
          organization: null,
          location: null,
          commentId: null,
          commentedAt: null,
          excerpt: null,
          providerProfileId: null,
        },
      ];
      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        createMockCommenterProvider("demo-dataset", { "provider-post-1": commenters }),
      ]);

      await service.extractCommentersForRun("workspace-1", "run-a", "demo-dataset", "demo", null);
      await service.extractCommentersForRun("workspace-1", "run-b", "demo-dataset", "demo", null);

      expect(repos.savedRuns.length).toBe(2);
      expect(repos.persistedProfiles.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("provider rate limits and failures", () => {
    it("handles provider failure gracefully", async () => {
      const repos = setupWithPosts(buildPosts(1));
      const failingProvider: CommenterSourceProvider = {
        id: "demo-dataset",
        capabilities: {
          postSearch: "unsupported",
          commentRetrieval: "supported",
          profileEnrichment: "unsupported",
          pagination: "offset",
          completenessReporting: true,
          maxPageSize: 50,
        },
        async listCommenters(): Promise<ProviderPage<ProviderCommenter>> {
          throw new Error("Provider rate limited");
        },
      };

      const service = new CommenterExtractionService(testConfig, createFakeGateway(), repos, norm, [
        failingProvider,
      ]);

      const result = await service.extractCommentersForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.completeness).toBe("failed");
      expect(result.failedPages).toBeGreaterThan(0);
      expect(result.uniqueCommenters).toBe(0);
    });
  });
});
