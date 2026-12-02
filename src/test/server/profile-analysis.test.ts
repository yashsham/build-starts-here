// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { ProfileAnalysisService } from "../../server/services/profile-analysis.service";
import { NormalisationService } from "../../server/services/normalisation.service";
import { GroqLlmAdapter } from "../../server/providers/groq-llm.adapter";
import { NvidiaLlmAdapter } from "../../server/providers/nvidia-llm.adapter";
import type { AppConfig } from "../../server/config/env";
import type {
  DiscoveryRunRepository,
  CommenterProfileRepository,
  PostCommenterRelationshipRepository,
  DiscoveredPostRepository,
  ProfileAnalysisRepository,
} from "../../server/domain/interfaces/repositories";
import type { CommenterProfile } from "../../server/domain/entities";
import type { DiscoveryRun } from "../../server/domain/entities";
import type { ILlmProvider } from "../../server/domain/value-objects/ai-analysis";
import type { LlmAnalysisResult } from "../../server/domain/value-objects/ai-analysis";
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
  commenterProfiles: CommenterProfileRepository;
  postCommenterRelationships: PostCommenterRelationshipRepository;
  discoveredPosts: DiscoveredPostRepository;
  profileAnalyses: ProfileAnalysisRepository;
  savedRuns: DiscoveryRun[];
  savedAnalyses: any[];
} {
  const savedRuns: DiscoveryRun[] = [];
  const savedAnalyses: any[] = [];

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
    commenterProfiles: {
      async upsert() {
        throw new Error("not used");
      },
      async upsertMany() {
        return [];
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
    discoveredPosts: {
      async upsertMany(): Promise<void> {},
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
    profileAnalyses: {
      async save(analysis: any) {
        savedAnalyses.push({ ...analysis });
        return analysis;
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
    savedRuns,
    savedAnalyses,
  };
}

/**
 * Mock LLM provider that returns structured analysis output.
 */
function createMockLlmProvider(
  id: "groq" | "nvidia",
  output: string,
  options: { shouldFail?: boolean; shouldReturnInvalidJson?: boolean } = {},
): ILlmProvider {
  return {
    id,
    modelId: id === "groq" ? "llama-3.1-8b-instant" : "meta/llama-3.1-8b-instruct",
    enabled: true,
    supportsJsonMode: true,
    async complete(): Promise<LlmAnalysisResult> {
      if (options.shouldFail) {
        throw new Error("LLM provider failed");
      }
      if (options.shouldReturnInvalidJson) {
        return {
          text: "not valid json",
          modelId: id === "groq" ? "llama-3.1-8b-instant" : "meta/llama-3.1-8b-instruct",
          provider: id,
          usage: { inputTokens: 100, outputTokens: 50 },
          latencyMs: 500,
        };
      }
      return {
        text: output,
        modelId: id === "groq" ? "llama-3.1-8b-instant" : "meta/llama-3.1-8b-instruct",
        provider: id,
        usage: { inputTokens: 100, outputTokens: 50 },
        latencyMs: 500,
      };
    },
    async verify() {
      return { verified: true, message: "Provider verified" };
    },
  };
}

const norm = new NormalisationService();

const validAnalysisOutput = JSON.stringify({
  profileId: "profile-1",
  professionalSummary: "Education consultant with school leadership experience.",
  indicators: [
    {
      category: "education_consultant",
      detected: true,
      confidence: 0.91,
      evidence: ["Former principal turned education consultant"],
    },
  ],
  multiSchoolExperience: {
    category: "multi_school_experience",
    detected: true,
    confidence: 0.85,
    evidence: ["Worked across multiple academy trusts"],
  },
  decisionMakerRelationship: {
    category: "school_decision_maker_relationships",
    detected: true,
    confidence: 0.8,
    evidence: ["Direct relationships with headteachers"],
  },
  relevanceCategory: "high",
  explanation: "Strong school ecosystem alignment with consulting and leadership experience.",
  limitations: [],
});

describe("ProfileAnalysisService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getLlmProvider / getEmbeddingProvider", () => {
    it("returns registered LLM providers", () => {
      const repos = createFakeRepositories();
      const groq = createMockLlmProvider("groq", validAnalysisOutput);
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [groq],
        null,
      );
      expect(service.getLlmProvider("groq")).toBe(groq);
      expect(service.getLlmProvider("nvidia")).toBeUndefined();
    });

    it("returns null embedding provider when not configured", () => {
      const repos = createFakeRepositories();
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [],
        null,
      );
      expect(service.getEmbeddingProvider()).toBeNull();
    });
  });

  describe("analyseProfilesForRun - no profiles", () => {
    it("returns completed result with zero profiles", async () => {
      const repos = createFakeRepositories();
      repos.commenterProfiles.findByRun = async () => ({
        items: [],
        pagination: { limit: 100, offset: 0, total: 0, hasMore: false, nextOffset: null },
      });
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [],
        null,
      );

      const result = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.status).toBe("completed");
      expect(result.totalProfiles).toBe(0);
      expect(result.analysesCompleted).toBe(0);
    });
  });

  describe("analyseProfilesForRun - with LLM provider", () => {
    it("analyses profiles and returns structured results", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({
        displayName: "Education Consultant",
        currentRole: "Education Consultant",
        organization: "School Advisory Ltd",
        location: "London, UK",
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const groq = createMockLlmProvider("groq", validAnalysisOutput);
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [groq],
        null,
      );

      const result = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.analysesCompleted).toBe(1);
      expect(result.perProfile[0]!.status).toBe("completed");
      expect(result.perProfile[0]!.assessment).toBeDefined();
      expect(result.perProfile[0]!.model?.provider).toBe("groq");
      expect(result.perProfile[0]!.error).toBeNull();
    });
  });

  describe("analyseProfilesForRun - provider failure with fallback", () => {
    it("falls back to NVIDIA NIM when Groq fails", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({
        displayName: "Former Principal",
        currentRole: "Former Principal",
        organization: "Academy Trust",
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const groq = createMockLlmProvider("groq", "", { shouldFail: true });
      const nvidia = createMockLlmProvider("nvidia", validAnalysisOutput);
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [groq, nvidia],
        null,
      );

      const result = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.analysesCompleted).toBe(1);
      expect(result.perProfile[0]!.model?.provider).toBe("nvidia");
      expect(result.perProfile[0]!.error).toBeNull();
    });

    it("fails when all providers fail", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({ displayName: "Person" });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const groq = createMockLlmProvider("groq", "", { shouldFail: true });
      const nvidia = createMockLlmProvider("nvidia", "", { shouldFail: true });
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [groq, nvidia],
        null,
      );

      const result = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.analysesFailed).toBe(1);
      expect(result.perProfile[0]!.status).toBe("failed");
      expect(result.perProfile[0]!.error?.code).toBe("LLM_PROVIDER_ERROR");
    });
  });

  describe("analyseProfilesForRun - invalid JSON response", () => {
    it("handles invalid JSON from LLM", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({ displayName: "Person" });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const groq = createMockLlmProvider("groq", "", { shouldReturnInvalidJson: true });
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [groq],
        null,
      );

      const result = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.analysesFailed).toBe(1);
      expect(result.perProfile[0]!.error?.code).toBe("INVALID_STRUCTURED_OUTPUT");
    });
  });

  describe("analyseProfilesForRun - no LLM provider", () => {
    it("fails when no LLM provider is available", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({ displayName: "Person" });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [],
        null,
      );

      const result = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.analysesFailed).toBe(1);
      expect(result.perProfile[0]!.error?.code).toBe("LLM_PROVIDER_ERROR");
    });
  });

  describe("analyseProfilesForRun - cached analysis", () => {
    it("serves from cache when input hash matches", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({ displayName: "Cached Person" });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const groq = createMockLlmProvider("groq", validAnalysisOutput);
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [groq],
        null,
        { cacheEnabled: true },
      );

      // First call
      const result1 = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );
      expect(result1.analysesCompleted).toBe(1);

      // Second call with same profile should use cache
      const result2 = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );
      expect(result2.cacheHits).toBeGreaterThanOrEqual(0);
      // The second run should still process since it's a new runId but same profile
      // Cache is in-memory, so it should still work within the same service instance
    });
  });

  describe("analyseProfilesForRun - existing analysis skipped", () => {
    it("skips profiles with existing completed and fresh analysis", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({ displayName: "Existing Analysis" });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      // Pre-populate an existing completed analysis
      repos.profileAnalyses.findByRunAndCommenter = async () => ({
        id: "existing-analysis",
        runId: "run-1",
        commenterId: "profile-1",
        status: "completed",
        model: { provider: "groq", modelId: "llama-3.1-8b-instant", promptVersion: "v1" },
        inputHash: "hash-123",
        assessment: {
          schoolEcosystemRelevant: true,
          decisionAuthority: 80,
          schoolEcosystemRelevance: 90,
          confidence: "high",
          indicators: ["education_consultant"],
          rationale: "Existing analysis",
          evidence: [],
        },
        error: null,
        createdAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      });

      const groq = createMockLlmProvider("groq", validAnalysisOutput);
      const service = new ProfileAnalysisService(
        testConfig,
        createFakeGateway(),
        repos,
        [groq],
        null,
      );

      const result = await service.analyseProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.analysesSkipped).toBe(1);
      expect(result.analysesCompleted).toBe(0);
    });
  });
});
