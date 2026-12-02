// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  NormalisationService,
} from "../../server/services/normalisation.service";
import {
  ExportService,
} from "../../server/services/export-service";
import type { AppConfig } from "../../server/config/env";
import type {
  DiscoveryRunRepository,
  CommenterProfileRepository,
  DiscoveredPostRepository,
  PostCommenterRelationshipRepository,
  ProfileAnalysisRepository,
  RelevanceScoreRepository,
  ExportRecord,
  ExportRepository,
} from "../../server/domain/interfaces/repositories";
import type {
  CommenterProfile,
  DiscoveredPost,
  PostCommenterRelationship,
  ProfileAnalysis,
  RelevanceScore,
  DiscoveryRun,
} from "../../server/domain/entities";
import type {
  ExportFormat,
  ExportScopeConfig,
  ExportPackage,
} from "../../server/domain/value-objects/export";
import type { SupabaseGateway } from "../../server/domain/interfaces/services";
import { loadConfig } from "../../server/config/env";
import { SystemClock } from "../../server/utils/clock";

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

function makeProfile(overrides: Partial<CommenterProfile> = {}): CommenterProfile {
  return {
    id: "profile-1",
    workspaceId: "workspace-1",
    identityKey: "url:https://www.linkedin.com/in/test-person",
    identityKind: "canonical_url",
    canonicalProfileUrl: "https://www.linkedin.com/in/test-person",
    displayName: "Test Person",
    headline: null,
    currentRole: null,
    organization: null,
    location: null,
    providerProfileId: null,
    provenance: {
      sourceId: "demo-dataset",
      sourceKind: "demo",
      providerId: null,
      retrievedAt: "2026-12-01T00:00:00.000Z",
      extractionMethod: "commenter-extraction",
      evidenceRefs: [],
    },
    firstSeenAt: "2026-12-01T00:00:00.000Z",
    lastSeenAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makePost(overrides: Partial<DiscoveredPost> = {}): DiscoveredPost {
  return {
    id: "post-1",
    runId: "run-1",
    sourceId: "demo-dataset",
    providerPostId: "provider-post-1",
    canonicalUrl: "https://www.linkedin.com/posts/test-post-1",
    authorName: "Test Author",
    authorProfileUrl: null,
    publishedAt: "2026-11-24T14:30:00Z",
    contentSnippet: "Test snippet",
    matchedPhrase: "K12 B2B Sales",
    extractionStatus: "complete",
    provenance: {
      sourceId: "demo-dataset",
      sourceKind: "demo",
      providerId: null,
      retrievedAt: "2026-12-01T00:00:00.000Z",
      extractionMethod: "post-discovery",
      evidenceRefs: [],
    },
    createdAt: "2026-11-24T14:30:00.000Z",
    ...overrides,
  };
}

function makeRelationship(overrides: Partial<PostCommenterRelationship> = {}): PostCommenterRelationship {
  return {
    postId: "post-1",
    commenterId: "profile-1",
    runId: "run-1",
    sourceId: "demo-dataset",
    commentCount: 1,
    firstCommentAt: "2026-11-24T14:30:00Z",
    lastCommentAt: "2026-11-24T14:30:00Z",
    extractionStatus: "complete",
    evidence: [],
    provenance: {
      sourceId: "demo-dataset",
      sourceKind: "demo",
      providerId: null,
      retrievedAt: "2026-12-01T00:00:00.000Z",
      extractionMethod: "commenter-extraction",
      evidenceRefs: [],
    },
    createdAt: "2026-11-24T14:30:00.000Z",
    ...overrides,
  };
}

function makeAnalysis(overrides: Partial<ProfileAnalysis> = {}): ProfileAnalysis {
  return {
    id: "analysis-1",
    commenterId: "profile-1",
    runId: "run-1",
    status: "completed",
    model: {
      provider: "groq",
      modelId: "llama-3.1-8b-instant",
      promptVersion: "v1",
    },
    inputHash: "hash-1",
    assessment: {
      schoolEcosystemRelevant: true,
      decisionAuthority: 80,
      schoolEcosystemRelevance: 90,
      confidence: "high",
      indicators: ["education_consultant"],
      rationale: "Education consultant",
      evidence: [
        { field: "education_consultant", quote: "Education consultant", sourceUrl: null },
      ],
    },
    error: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    completedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeScore(overrides: Partial<RelevanceScore> = {}): RelevanceScore {
  return {
    analysisId: "analysis-1",
    commenterId: "profile-1",
    runId: "run-1",
    total: 85,
    components: {
      semanticRelevance: 80,
      decisionAuthority: 90,
      schoolEcosystem: 85,
      engagementDepth: 70,
      evidenceQuality: 90,
    },
    weights: {
      semanticRelevance: 30,
      decisionAuthority: 25,
      schoolEcosystem: 20,
      engagementDepth: 15,
      evidenceQuality: 10,
    },
    rationale: "Strong school ecosystem alignment.",
    confidence: "high",
    computedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRun(overrides: Partial<DiscoveryRun> = {}): DiscoveryRun {
  return {
    id: "run-1",
    workspaceId: "workspace-1",
    phrase: "K12 B2B Sales",
    sourceId: "demo-dataset",
    status: "completed",
    requestedPostLimit: 5,
    counts: { posts: 1, commenters: 1, relationships: 1 },
    error: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    startedAt: "2026-12-01T00:00:00.000Z",
    completedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function createFakeRepositories(): {
  discoveryRuns: DiscoveryRunRepository;
  commenterProfiles: CommenterProfileRepository;
  discoveredPosts: DiscoveredPostRepository;
  postCommenterRelationships: PostCommenterRelationshipRepository;
  profileAnalyses: ProfileAnalysisRepository;
  relevanceScores: RelevanceScoreRepository;
  exportRecords: ExportRepository;
} {
  const exportRecords: ExportRecord[] = [];
  return {
    discoveryRuns: {
      async create() { throw new Error("not used"); },
      async save() { throw new Error("not used"); },
      async findById(id: string) {
        return makeRun({ id }) as DiscoveryRun;
      },
      async listByWorkspace() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
    },
    commenterProfiles: {
      async upsert() { throw new Error("not used"); },
      async upsertMany() { return []; },
      async findById() { return null; },
      async findByRun() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
    },
    discoveredPosts: {
      async upsertMany() { return []; },
      async listByRun() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async countByRun() { return 0; },
    },
    postCommenterRelationships: {
      async createManyIfAbsent() { return { inserted: 0, skipped: 0 }; },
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
      async save() { throw new Error("not used"); },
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
      async save() { throw new Error("not used"); },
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
    exportRecords: {
      async create(record: ExportRecord) {
        exportRecords.push({ ...record });
        return record;
      },
      async findById(id: string) {
        return exportRecords.find((r) => r.id === id) ?? null;
      },
      async listByRun() {
        return {
          items: [],
          pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
        };
      },
      async updateStatus() {
        return { ...exportRecords[0] } as ExportRecord;
      },
    },
  } as unknown as {
    discoveryRuns: DiscoveryRunRepository;
    commenterProfiles: CommenterProfileRepository;
    discoveredPosts: DiscoveredPostRepository;
    postCommenterRelationships: PostCommenterRelationshipRepository;
    profileAnalyses: ProfileAnalysisRepository;
    relevanceScores: RelevanceScoreRepository;
    exportRecords: ExportRepository;
  };
}

const norm = new NormalisationService();

describe("ExportService", () => {
  const testConfig: AppConfig = loadConfig({}, { includeProcessEnv: false });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("validateExportRequest", () => {
    it("validates a valid export request", () => {
      const repos = createFakeRepositories();
      const service = new ExportService(
        createFakeGateway(),
        new SystemClock(),
        repos,
      );

      const request = service.validateExportRequest(
        "run-1",
        "csv",
        {
          scope: "all",
          includePosts: true,
          includeRelationships: true,
          includeAnalysis: true,
          includeRankings: true,
        },
        null,
      );

      expect(request.runId).toBe("run-1");
      expect(request.format).toBe("csv");
      expect(request.scopeConfig.scope).toBe("all");
    });

    it("rejects invalid format", () => {
      const repos = createFakeRepositories();
      const service = new ExportService(
        createFakeGateway(),
        new SystemClock(),
        repos,
      );

      expect(() => {
        service.validateExportRequest(
          "run-1",
          "xml" as ExportFormat,
          { scope: "all", includePosts: true, includeRelationships: true, includeAnalysis: true, includeRankings: true },
          null,
        );
      }).toThrow();
    });
  });

  describe("generateExportData", () => {
    it("generates export data for a run with no profiles", async () => {
      const repos = createFakeRepositories();
      const service = new ExportService(
        createFakeGateway(),
        new SystemClock(),
        repos,
      );

      const result = await service.generateExportData(
        "run-1",
        "csv",
        {
          scope: "all",
          includePosts: true,
          includeRelationships: true,
          includeAnalysis: true,
          includeRankings: true,
        },
        "workspace-1",
      );

      expect(result.runId).toBe("run-1");
      expect(result.posts).toHaveLength(0);
      expect(result.commenters).toHaveLength(0);
      expect(result.relationships).toHaveLength(0);
      expect(result.analyses).toHaveLength(0);
      expect(result.rankings).toHaveLength(0);
    });

    it("generates export data with profiles, posts, and relationships", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile();
      const post = makePost();
      const relationship = makeRelationship();
      const analysis = makeAnalysis();
      const score = makeScore();

      // Override repository methods to return test data
      (repos.commenterProfiles as any).findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });
      (repos.discoveredPosts as any).listByRun = async () => ({
        items: [post],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });
      (repos.postCommenterRelationships as any).listByRun = async () => ({
        items: [relationship],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });
      (repos.profileAnalyses as any).listByRun = async () => ({
        items: [analysis],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });
      (repos.relevanceScores as any).listByRun = async () => ({
        items: [score],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const service = new ExportService(
        createFakeGateway(),
        new SystemClock(),
        repos,
      );

      const result = await service.generateExportData(
        "run-1",
        "csv",
        {
          scope: "all",
          includePosts: true,
          includeRelationships: true,
          includeAnalysis: true,
          includeRankings: true,
        },
        "workspace-1",
      );

      expect(result.posts).toHaveLength(1);
      expect(result.commenters).toHaveLength(1);
      expect(result.relationships).toHaveLength(1);
      expect(result.analyses).toHaveLength(1);
      expect(result.rankings).toHaveLength(1);
      expect(result.format).toBe("csv");
      expect(result.metadata.partialExtractionWarning).toBeNull();
    });
  });

  describe("generateCsv", () => {
    it("generates CSV with all sections", () => {
      const repos = createFakeRepositories();
      const service = new ExportService(
        createFakeGateway(),
        new SystemClock(),
        repos,
      );

      const packageData: ExportPackage = {
        exportId: "export-1",
        format: "csv",
        runId: "run-1",
        scopeConfig: {
          scope: "all",
          includePosts: true,
          includeRelationships: true,
          includeAnalysis: true,
          includeRankings: true,
        },
        posts: [
          {
            postId: "post-1",
            runId: "run-1",
            providerPostId: "provider-post-1",
            postUrl: "https://www.linkedin.com/posts/test",
            authorName: "Test Author",
            authorProfileUrl: null,
            publishedAt: "2026-11-24T14:30:00Z",
            contentSnippet: "Test snippet",
            matchedPhrase: "K12 B2B Sales",
            extractionStatus: "complete",
            sourceId: "demo-dataset",
          },
        ],
        commenters: [
          {
            commenterId: "profile-1",
            runId: "run-1",
            identityKey: "url:https://www.linkedin.com/in/test-person",
            identityKind: "canonical_url",
            canonicalProfileUrl: "https://www.linkedin.com/in/test-person",
            displayName: "Test Person",
            headline: null,
            currentRole: "Education Consultant",
            organization: "School Advisory Ltd",
            location: "London, UK",
            providerProfileId: null,
            completenessPercentage: 80,
            enrichmentStatus: "completed",
            firstSeenAt: "2026-12-01T00:00:00.000Z",
            lastSeenAt: "2026-12-01T00:00:00.000Z",
          },
        ],
        relationships: [
          {
            relationshipId: "rel-1",
            postId: "post-1",
            commenterId: "profile-1",
            runId: "run-1",
            postUrl: "https://www.linkedin.com/posts/test",
            profileUrl: "https://www.linkedin.com/in/test-person",
            commentCount: 1,
            firstCommentAt: "2026-11-24T14:30:00Z",
            lastCommentAt: "2026-11-24T14:30:00Z",
            extractionStatus: "complete",
            sourceReference: "{}",
          },
        ],
        analyses: [
          {
            analysisId: "analysis-1",
            commenterId: "profile-1",
            runId: "run-1",
            analysisStatus: "completed",
            schoolEcosystemRelevant: true,
            decisionAuthority: 80,
            schoolEcosystemRelevance: 90,
            confidence: "high",
            indicators: ["education_consultant"],
            rationale: "Education consultant",
            evidenceCount: 1,
            modelProvider: "groq",
            modelId: "llama-3.1-8b-instant",
            rankingVersion: "v1",
            computedAt: "2026-12-01T00:00:00.000Z",
          },
        ],
        rankings: [
          {
            rank: 1,
            commenterId: "profile-1",
            overallScore: 85,
            relevanceCategory: "high",
            confidence: "high",
            schoolEcosystemScore: 85,
            decisionMakerScore: 80,
            k12B2BProfessionalScore: 80,
            multiSchoolScore: 85,
            evidenceStrengthScore: 90,
            explanation: "Strong school ecosystem alignment.",
            rankingVersion: "v1",
          },
        ],
        metadata: {
          generatedAt: "2026-12-01T00:00:00.000Z",
          source: "demo-dataset",
          recordCounts: {
            posts: 1,
            commenters: 1,
            relationships: 1,
            analyses: 1,
            rankings: 1,
          },
          partialExtractionWarning: null,
        },
      };

      const csv = service.generateCsv(packageData);

      expect(csv).toContain("## Posts");
      expect(csv).toContain("## Commenters");
      expect(csv).toContain("## Post-Commenter Relationships");
      expect(csv).toContain("## Profile Analyses");
      expect(csv).toContain("## Rankings");
      expect(csv).toContain("## Export Metadata");
      expect(csv).toContain("Test Person");
      expect(csv).toContain("Education Consultant");
      expect(csv).toContain("School Advisory Ltd");
    });
  });

  describe("generateJson", () => {
    it("generates JSON export", () => {
      const repos = createFakeRepositories();
      const service = new ExportService(
        createFakeGateway(),
        new SystemClock(),
        repos,
      );

      const packageData: ExportPackage = {
        exportId: "export-1",
        format: "json",
        runId: "run-1",
        scopeConfig: {
          scope: "all",
          includePosts: true,
          includeRelationships: true,
          includeAnalysis: true,
          includeRankings: true,
        },
        posts: [],
        commenters: [],
        relationships: [],
        analyses: [],
        rankings: [],
        metadata: {
          generatedAt: "2026-12-01T00:00:00.000Z",
          source: "demo-dataset",
          recordCounts: {
            posts: 0,
            commenters: 0,
            relationships: 0,
            analyses: 0,
            rankings: 0,
          },
          partialExtractionWarning: null,
        },
      };

      const run = makeRun();
      const json = service.generateJson(run, packageData, {
        scope: "all",
        includePosts: true,
        includeRelationships: true,
        includeAnalysis: true,
        includeRankings: true,
      });

      const parsed = JSON.parse(json);
      expect(parsed.schema_version).toBe("1.0");
      expect(parsed.discovery_run.id).toBe("run-1");
      expect(parsed.discovery_run.phrase).toBe("K12 B2B Sales");
      expect(parsed.metadata.generated_at).toBe("2026-12-01T00:00:00.000Z");
    });
  });

  describe("edge cases", () => {
    it("handles empty export gracefully", async () => {
      const repos = createFakeRepositories();
      const service = new ExportService(
        createFakeGateway(),
        new SystemClock(),
        repos,
      );

      const result = await service.generateExportData(
        "run-1",
        "json",
        {
          scope: "all",
          includePosts: true,
          includeRelationships: true,
          includeAnalysis: true,
          includeRankings: true,
        },
        "workspace-1",
      );

      expect(result.posts).toHaveLength(0);
      expect(result.commenters).toHaveLength(0);
      expect(result.relationships).toHaveLength(0);
      expect(result.analyses).toHaveLength(0);
      expect(result.rankings).toHaveLength(0);
    });

    it("filters by selected profile IDs", async () => {
      const repos = createFakeRepositories();
      const profile1 = makeProfile({ id: "profile-1" });
      const profile2 = makeProfile({ id: "profile-2" });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile1, profile2],
        pagination: { limit: 100, offset: 0, total: 2, hasMore: false, nextOffset: null },
      });

      const service = new ExportService(
        createFakeGateway(),
        new SystemClock(),
        repos,
      );

      const result = await service.generateExportData(
        "run-1",
        "csv",
        {
          scope: "selected",
          profileIds: ["profile-1"],
          includePosts: true,
          includeRelationships: true,
          includeAnalysis: true,
          includeRankings: true,
        },
        "workspace-1",
      );

      expect(result.commenters).toHaveLength(1);
      expect(result.commenters[0]!.commenterId).toBe("profile-1");
    });
  });
});
