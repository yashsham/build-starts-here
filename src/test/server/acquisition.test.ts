// @vitest-environment node
import { describe, it, expect } from "vitest";
import { NormalisationService } from "../../server/services/normalisation.service";
import { ManualUrlsAdapter } from "../../server/providers/manual-urls.adapter";
import { UploadProviderAdapter } from "../../server/providers/upload-provider.adapter";
import { LicensedProviderAdapter } from "../../server/providers/licensed-provider.adapter";
import { DemoProviderAdapter } from "../../server/providers/demo-provider.adapter";
import { AcquisitionService } from "../../server/services/acquisition.service";
import type { AppConfig } from "../../server/config/env";
import type { CommenterProfile } from "../../server/domain/entities";
import type {
  DiscoveryRunRepository,
  DiscoveredPostRepository,
  CommenterProfileRepository,
  PostCommenterRelationshipRepository,
  ProfileAnalysisRepository,
  RelevanceScoreRepository,
  DataSourceRepository,
} from "../../server/domain/interfaces/repositories";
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
  commenterProfiles: CommenterProfileRepository;
  postCommenterRelationships: PostCommenterRelationshipRepository;
  profileAnalyses: ProfileAnalysisRepository;
  relevanceScores: RelevanceScoreRepository;
  dataSources: DataSourceRepository;
} {
  return {
    discoveryRuns: {
      async create() {
        throw new Error("not used");
      },
      async save() {
        throw new Error("not used");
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
      async upsertMany() {},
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
    commenterProfiles: {
      async upsert(profile: CommenterProfile) {
        return profile;
      },
      async upsertMany(profiles: readonly CommenterProfile[]) {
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
    profileAnalyses: {
      async save() {
        throw new Error("not used");
      },
      async listByRun() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async findByRunAndCommenter() {
        return null;
      },
    },
    relevanceScores: {
      async save() {
        throw new Error("not used");
      },
      async listByRun() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async findByRunAndCommenter() {
        return null;
      },
    },
    dataSources: {
      async list() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async findById() {
        return null;
      },
    },
  };
}

describe("NormalisationService", () => {
  const norm = new NormalisationService();

  it("normalises LinkedIn post URLs", () => {
    const result = norm.normaliseUrl("https://www.linkedin.com/posts/user/post-slug/");
    expect(result.url).toBe("https://www.linkedin.com/posts/user/post-slug");
    expect(result.isLinkedIn).toBe(true);
    expect(result.isPostUrl).toBe(true);
    expect(result.isProfileUrl).toBe(false);
    expect(result.error).toBeNull();
  });

  it("normalises LinkedIn profile URLs", () => {
    const result = norm.normaliseUrl("https://www.linkedin.com/in/john-doe");
    expect(result.isLinkedIn).toBe(true);
    expect(result.isProfileUrl).toBe(true);
    expect(result.isPostUrl).toBe(false);
    expect(result.error).toBeNull();
  });

  it("rejects non-HTTPS URLs", () => {
    const result = norm.normaliseUrl("http://example.com");
    expect(result.error).toBe("not_https");
  });

  it("rejects invalid URLs", () => {
    const result = norm.normaliseUrl("not-a-url");
    expect(result.error).toBe("invalid");
  });

  it("returns null for empty input", () => {
    const result = norm.normaliseUrl("");
    expect(result.url).toBeNull();
    expect(result.error).toBe("empty");
  });

  it("normalises names", () => {
    expect(norm.normaliseName("  John   Doe  ")).toBe("John Doe");
    expect(norm.normaliseName("")).toBeNull();
    expect(norm.normaliseName(null)).toBeNull();
  });

  it("normalises timestamps", () => {
    expect(norm.normaliseTimestamp("2026-11-24T14:30:00Z")).toBe("2026-11-24T14:30:00.000Z");
    expect(norm.normaliseTimestamp("not-a-date")).toBeNull();
    expect(norm.normaliseTimestamp("")).toBeNull();
  });

  it("builds identity key from profile URL", () => {
    const key = norm.buildIdentityKey({
      profileUrl: "https://www.linkedin.com/in/john-doe",
    });
    expect(key.kind).toBe("url");
    expect(key.key).toBe("url:https://www.linkedin.com/in/john-doe");
  });

  it("builds identity key from provider ID", () => {
    const key = norm.buildIdentityKey({
      providerProfileId: "12345",
    });
    expect(key.kind).toBe("provider_id");
    expect(key.key).toBe("provider:12345");
  });

  it("builds provisional identity key from name", () => {
    const key = norm.buildIdentityKey({
      name: "John Doe",
      organisation: "Acme Corp",
    });
    expect(key.kind).toBe("provisional");
    expect(key.key).toBe("provisional:john doe|acme corp");
  });

  it("throws when no identifiers available", () => {
    expect(() => norm.buildIdentityKey({})).toThrow();
  });

  it("deduplicates commenters by identity key", () => {
    const results = [
      { index: 0, profileUrl: "https://www.linkedin.com/in/john-doe", name: "John Doe" },
      { index: 1, profileUrl: "https://www.linkedin.com/in/john-doe", name: "John Doe Updated" },
      { index: 2, name: "Jane Smith" },
    ];

    const { unique, indexMap } = norm.deduplicateCommenters(results);

    expect(unique).toHaveLength(2);
    expect(indexMap.get(0)).toBe(0);
    expect(indexMap.get(1)).toBe(0);
    expect(indexMap.get(2)).toBe(1);
  });
});

describe("ManualUrlsAdapter", () => {
  const adapter = new ManualUrlsAdapter();

  it("validates and deduplicates LinkedIn post URLs", () => {
    const result = adapter.validateAndDeduplicate([
      "https://www.linkedin.com/posts/user/post-1",
      "https://www.linkedin.com/posts/user/post-1",
      "https://example.com/not-linkedin",
      "http://www.linkedin.com/posts/user/post-2",
      "https://www.linkedin.com/in/profile",
      "https://www.linkedin.com/posts/user/post-3",
    ]);

    expect(result.valid).toHaveLength(2);
    expect(result.valid).toContain("https://www.linkedin.com/posts/user/post-1");
    expect(result.valid).toContain("https://www.linkedin.com/posts/user/post-3");
    expect(result.rejected).toHaveLength(4);
  });

  it("converts valid URLs to ProviderPost shapes", () => {
    const posts = adapter.toProviderPosts(["https://www.linkedin.com/posts/user/post-1"]);
    expect(posts).toHaveLength(1);
    expect(posts.at(0)!.url).toBe("https://www.linkedin.com/posts/user/post-1");
    expect(posts.at(0)!.providerPostId).toBeNull();
    expect(posts.at(0)!.authorName).toBeNull();
  });

  it("searchPosts returns empty with warning", async () => {
    const result = await adapter.searchPosts(
      { phrase: "test", limit: 5, since: null, locale: null },
      { requestId: "test" },
    );
    expect(result.items).toHaveLength(0);
    expect(result.warnings.some((w) => w.includes("phrase-based search"))).toBe(true);
  });

  it("listCommenters returns empty with warning", async () => {
    const result = await adapter.listCommenters(
      { providerPostId: "post-1", url: null },
      { requestId: "test" },
    );
    expect(result.items).toHaveLength(0);
  });
});

describe("UploadProviderAdapter", () => {
  const adapter = new UploadProviderAdapter();

  it("validates file size", () => {
    const result = adapter.validateFileSize(5 * 1024 * 1024);
    expect(result.valid).toBe(true);

    const oversized = adapter.validateFileSize(20 * 1024 * 1024);
    expect(oversized.valid).toBe(false);
    expect(oversized.error).toBeDefined();
  });

  it("validates file name", () => {
    expect(adapter.validateFileName("data.csv").valid).toBe(true);
    expect(adapter.validateFileName("data.json").valid).toBe(true);
    expect(adapter.validateFileName("data.txt").valid).toBe(false);
  });

  it("parses JSON dataset", () => {
    const json = JSON.stringify({
      posts: [
        {
          id: "post-1",
          url: "https://www.linkedin.com/posts/user/post-1",
          author: "John Doe",
          snippet: "[DEMO DATA] Test post",
        },
      ],
      commenters: [
        {
          id: "person-1",
          name: "Jane Smith [DEMO]",
          profileUrl: "https://www.linkedin.com/in/jane-smith-demo",
          currentRole: "Director",
        },
      ],
      relationships: [{ postId: "post-1", commenterId: "person-1" }],
    });

    const result = adapter.parseFile("test.json", json, "Test Source");
    expect(result.dataset.posts).toHaveLength(1);
    expect(result.dataset.commenters).toHaveLength(1);
    expect(result.dataset.relationships).toHaveLength(1);
    expect(result.accepted).toBeGreaterThan(0);
  });

  it("rejects invalid file type", () => {
    expect(() => adapter.parseFile("data.txt", "", "Test")).toThrow();
  });
});

describe("LicensedProviderAdapter", () => {
  it("reports unsupported when not configured", () => {
    const adapter = new LicensedProviderAdapter(null);
    expect(adapter.isConfigured).toBe(false);
    expect(adapter.capabilities.postSearch).toBe("unsupported");
  });

  it("reports unverified when configured but not verified", async () => {
    const adapter = new LicensedProviderAdapter({
      enabled: true,
      providerId: "test-provider",
      baseUrl: "https://api.example.com",
      apiKey: "test-key",
    });
    expect(adapter.isConfigured).toBe(true);
    expect(adapter.isVerified).toBe(false);

    const result = await adapter.verify();
    expect(result.verified).toBe(false);
  });

  it("searchPosts returns empty when not verified", async () => {
    const adapter = new LicensedProviderAdapter({
      enabled: true,
      providerId: "test-provider",
      baseUrl: "https://api.example.com",
      apiKey: "test-key",
    });
    const result = await adapter.searchPosts(
      { phrase: "test", limit: 5, since: null, locale: null },
      { requestId: "test" },
    );
    expect(result.items).toHaveLength(0);
  });
});

describe("DemoProviderAdapter", () => {
  const adapter = new DemoProviderAdapter();

  it("returns demo posts with DEMO DATA label", async () => {
    const result = await adapter.searchPosts(
      { phrase: "K12", limit: 5, since: null, locale: null },
      { requestId: "test" },
    );
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items.length).toBeLessThanOrEqual(5);
    expect(result.warnings.some((w) => w.includes("DEMO DATA"))).toBe(true);
  });

  it("returns commenters for a demo post", async () => {
    const result = await adapter.listCommenters(
      { providerPostId: "demo-post-1", url: "https://www.linkedin.com/posts/test" },
      { requestId: "test" },
    );
    expect(result.items.length).toBeGreaterThan(0);
  });

  it("verifies successfully", async () => {
    const result = await adapter.verify();
    expect(result.verified).toBe(true);
  });
});

describe("AcquisitionService with fake gateway", () => {
  it("throws when Supabase is not configured", async () => {
    const gateway = createFakeGateway(false);
    const repos = createFakeRepositories();
    const norm = new NormalisationService();
    const demo = new DemoProviderAdapter();
    const manual = new ManualUrlsAdapter();
    const upload = new UploadProviderAdapter();
    const licensed = new LicensedProviderAdapter(null);

    const service = new AcquisitionService(testConfig, gateway, repos, norm, [
      demo,
      manual,
      upload,
      licensed,
    ]);

    await expect(
      service.executeDiscoveryRun(
        "workspace-1",
        { kind: "demo", sourceId: "demo-dataset", providerId: null, enabled: true },
        "test phrase",
        undefined,
        5,
      ),
    ).rejects.toThrow();
  });

  it("returns provider list from verifyAllProviders", async () => {
    const gateway = createFakeGateway(false);
    const repos = createFakeRepositories();
    const norm = new NormalisationService();
    const demo = new DemoProviderAdapter();
    const manual = new ManualUrlsAdapter();
    const upload = new UploadProviderAdapter();
    const licensed = new LicensedProviderAdapter(null);

    const service = new AcquisitionService(testConfig, gateway, repos, norm, [
      demo,
      manual,
      upload,
      licensed,
    ]);

    const results = await service.verifyAllProviders();
    expect(results.length).toBe(4);
    expect(results.find((r) => r.id === "demo-dataset")?.verified).toBe(true);
    expect(results.find((r) => r.id === "licensed-provider")?.verified).toBe(false);
  });
});
