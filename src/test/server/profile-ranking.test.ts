/* eslint-disable @typescript-eslint/no-explicit-any -- test doubles use dynamic repository payloads */
// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  RankingConfiguration,
  validateRankingConfiguration,
  categorizeRelevance,
  DEFAULT_RANKING_CONFIGURATION,
  type RelevanceCategory,
  type ScoringDimension,
} from "../../server/domain/value-objects/ranking";
import { RelevanceScoringService } from "../../server/services/relevance-scoring-service";
import { RankingService } from "../../server/services/ranking-service";
import { EvidenceStrengthEvaluator } from "../../server/services/evidence-strength-evaluator";
import { ScoringDimensionEvaluator } from "../../server/services/scoring-dimension-evaluator";
import { RankingExplanationBuilder } from "../../server/services/ranking-explanation-builder";
import type { CommenterProfile } from "../../server/domain/entities";
import type { ProfileAssessment } from "../../server/domain/entities/profile-analysis";
import type { CategorySimilarity } from "../../server/domain/value-objects/semantic";
import type { SupabaseGateway } from "../../server/domain/interfaces/services";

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

function makeAssessment(overrides: Partial<ProfileAssessment> = {}): ProfileAssessment {
  return {
    schoolEcosystemRelevant: true,
    decisionAuthority: 80,
    schoolEcosystemRelevance: 90,
    confidence: "high",
    indicators: ["education_consultant", "former_principal"],
    rationale: "Strong school ecosystem alignment.",
    evidence: [
      { field: "education_consultant", quote: "Education consultant", sourceUrl: null },
      { field: "former_principal", quote: "Former principal", sourceUrl: null },
    ],
    ...overrides,
  };
}

function makeSemanticResult(
  overrides: Partial<{
    categorySimilarities: Array<{
      categoryId: string;
      categoryLabel: string;
      similarity: number;
      evidence: string[];
      source: string;
    }>;
    maxSimilarity: number;
    bestMatchCategory: string | null;
  }> = {},
): {
  categorySimilarities: Array<{
    categoryId: string;
    categoryLabel: string;
    similarity: number;
    evidence: string[];
    source: string;
  }>;
  maxSimilarity: number;
  bestMatchCategory: string | null;
} {
  return {
    categorySimilarities: [
      {
        categoryId: "education_consultant",
        categoryLabel: "Education Consultant / Advisor",
        similarity: 0.85,
        evidence: ["Works with schools on curriculum"],
        source: "embedding",
      },
    ],
    maxSimilarity: 0.85,
    bestMatchCategory: "education_consultant",
    ...overrides,
  };
}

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

function createFakeRepositories(): {
  discoveryRuns: any;
  commenterProfiles: any;
  profileAnalyses: any;
  relevanceScores: any;
  savedScores: any[];
} {
  const savedScores: any[] = [];
  return {
    discoveryRuns: {
      async create() {
        throw new Error("not used");
      },
      async save() {
        throw new Error("not used");
      },
      async findById(id: string) {
        return {
          id,
          workspaceId: "workspace-1",
          phrase: "test",
          sourceId: "demo-dataset",
          status: "running",
          requestedPostLimit: 5,
          counts: { posts: 0, commenters: 0, relationships: 0 },
          error: null,
          createdAt: "2026-12-01T00:00:00.000Z",
          startedAt: "2026-12-01T00:00:00.000Z",
          completedAt: null,
        };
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
      async save(score: any) {
        savedScores.push({ ...score });
        return score;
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
    savedScores,
  };
}

describe("validateRankingConfiguration", () => {
  it("accepts valid configuration", () => {
    const result = validateRankingConfiguration(DEFAULT_RANKING_CONFIGURATION);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it("rejects weights that don't sum to 100", () => {
    const config: RankingConfiguration = {
      ...DEFAULT_RANKING_CONFIGURATION,
      weights: {
        ...DEFAULT_RANKING_CONFIGURATION.weights,
        school_ecosystem: 50,
      },
    };
    const result = validateRankingConfiguration(config);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("sum to 100"))).toBe(true);
  });

  it("rejects missing dimension weights", () => {
    const config: RankingConfiguration = {
      ...DEFAULT_RANKING_CONFIGURATION,
      weights: {
        school_ecosystem: 30,
        decision_maker_relationships: 25,
        k12_b2b_professional: 20,
        multi_school_experience: 15,
        // evidence_strength missing
      } as Record<ScoringDimension, number>,
    };
    const result = validateRankingConfiguration(config);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("evidence_strength"))).toBe(true);
  });

  it("rejects out-of-range weights", () => {
    const config: RankingConfiguration = {
      ...DEFAULT_RANKING_CONFIGURATION,
      weights: {
        ...DEFAULT_RANKING_CONFIGURATION.weights,
        school_ecosystem: 150,
      },
    };
    const result = validateRankingConfiguration(config);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("between 0 and 100"))).toBe(true);
  });

  it("rejects out-of-order category thresholds", () => {
    const config: RankingConfiguration = {
      ...DEFAULT_RANKING_CONFIGURATION,
      categoryThresholds: {
        ...DEFAULT_RANKING_CONFIGURATION.categoryThresholds,
        high: 30, // lower than medium (40)
        medium: 40,
        low: 15,
        insufficient_evidence: 0,
      },
    };
    const result = validateRankingConfiguration(config);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes("high threshold"))).toBe(true);
  });
});

describe("categorizeRelevance", () => {
  const thresholds = DEFAULT_RANKING_CONFIGURATION.categoryThresholds;

  it("categorizes high relevance", () => {
    expect(categorizeRelevance(85, thresholds)).toBe("high");
    expect(categorizeRelevance(70, thresholds)).toBe("high");
  });

  it("categorizes medium relevance", () => {
    expect(categorizeRelevance(55, thresholds)).toBe("medium");
    expect(categorizeRelevance(40, thresholds)).toBe("medium");
  });

  it("categorizes low relevance", () => {
    expect(categorizeRelevance(25, thresholds)).toBe("low");
    expect(categorizeRelevance(15, thresholds)).toBe("low");
  });

  it("categorizes insufficient evidence", () => {
    expect(categorizeRelevance(10, thresholds)).toBe("insufficient_evidence");
    expect(categorizeRelevance(0, thresholds)).toBe("insufficient_evidence");
  });
});

describe("EvidenceStrengthEvaluator", () => {
  const evaluator = new EvidenceStrengthEvaluator();

  it("returns strong strength for direct LLM evidence", () => {
    const result = evaluator.evaluateEvidenceStrength("school_ecosystem", makeAssessment(), null, {
      currentRole: "Education Consultant",
      organization: "School Advisory Ltd",
      headline: null,
      location: null,
    });
    expect(result.strength).toBe("strong");
    expect(result.score).toBeGreaterThanOrEqual(80);
  });

  it("returns weak strength for embedding-only evidence", () => {
    const result = evaluator.evaluateEvidenceStrength(
      "school_ecosystem",
      null,
      {
        categoryId: "education_consultant",
        categoryLabel: "Consultant",
        similarity: 0.8,
        evidence: [],
        source: "embedding",
      },
      { currentRole: null, organization: null, headline: null, location: null },
    );
    expect(result.strength).toBe("weak");
    expect(result.score).toBeLessThan(50);
  });

  it("returns none strength for no evidence", () => {
    const result = evaluator.evaluateEvidenceStrength("school_ecosystem", null, null, {
      currentRole: null,
      organization: null,
      headline: null,
      location: null,
    });
    expect(result.strength).toBe("none");
    expect(result.score).toBe(0);
  });
});

describe("ScoringDimensionEvaluator", () => {
  const evaluator = new ScoringDimensionEvaluator();

  it("scores school ecosystem dimension with LLM evidence", () => {
    const result = evaluator.evaluateDimension("school_ecosystem", 30, makeAssessment(), null, {
      currentRole: "Education Consultant",
      organization: "School Advisory Ltd",
      headline: null,
    });
    expect(result.score).toBeGreaterThan(0);
    expect(result.weight).toBe(30);
    expect(result.weightedScore).toBe(Math.round(result.score * 0.3));
  });

  it("handles missing assessment", () => {
    const result = evaluator.evaluateDimension("school_ecosystem", 30, null, null, {
      currentRole: null,
      organization: null,
      headline: null,
    });
    expect(result.score).toBe(0);
    expect(result.confidence).toBe("low");
  });

  it("tracks missing evidence fields", () => {
    const result = evaluator.evaluateDimension("school_ecosystem", 30, null, null, {
      currentRole: null,
      organization: null,
      headline: null,
    });
    expect(result.missingEvidence).toContain("currentRole");
    expect(result.missingEvidence).toContain("organization");
  });
});

describe("RankingExplanationBuilder", () => {
  const builder = new RankingExplanationBuilder();

  it("builds explanation for high relevance", () => {
    const result: any = {
      commenterId: "profile-1",
      overallScore: 85,
      dimensionScores: [
        {
          dimension: "school_ecosystem",
          score: 90,
          weight: 30,
          weightedScore: 27,
          evidence: ["Education consultant"],
          evidenceReferences: [],
          missingEvidence: [],
          confidence: "high",
        },
      ],
      evidenceStrength: [],
      relevanceCategory: "high",
      confidence: "high",
      explanation: {
        summary: "",
        positiveEvidence: [],
        missingEvidence: [],
        conflictingEvidence: [],
        methodology: "",
      },
      rankingVersion: "v1",
      computedAt: "2026-12-01T00:00:00.000Z",
      warnings: [],
    };
    const explanation = builder.buildExplanation(result);
    expect(explanation.summary).toContain("Strong potential relevance");
    expect(explanation.methodology).toContain("v1");
  });

  it("builds explanation for insufficient evidence", () => {
    const result: any = {
      commenterId: "profile-1",
      overallScore: 5,
      dimensionScores: [],
      evidenceStrength: [],
      relevanceCategory: "insufficient_evidence",
      confidence: "low",
      explanation: {
        summary: "",
        positiveEvidence: [],
        missingEvidence: [],
        conflictingEvidence: [],
        methodology: "",
      },
      rankingVersion: "v1",
      computedAt: "2026-12-01T00:00:00.000Z",
      warnings: [],
    };
    const explanation = builder.buildExplanation(result);
    expect(explanation.summary).toContain("Insufficient evidence");
  });
});

describe("RelevanceScoringService", () => {
  it("throws on invalid configuration", () => {
    const repos = createFakeRepositories();
    expect(() => {
      new RelevanceScoringService(
        {
          appEnv: "test",
          appVersion: "test",
          requestTimeoutMs: 5000,
          defaultWorkspaceId: "ws",
          supabase: null,
          ai: {
            groq: { enabled: false, apiKey: null, baseUrl: "", model: "" },
            nvidia: { enabled: false, apiKey: null, baseUrl: "", model: "" },
            embedding: {
              enabled: false,
              providerId: null,
              modelId: null,
              baseUrl: null,
              dimensions: null,
              apiKey: null,
            },
            gatewayUrl: null,
            gatewayToken: null,
          },
          langsmith: {
            endpoint: "https://api.smith.langchain.com",
            apiKey: null,
            projectName: "linkedinedxso",
            enabled: false,
          },
          corsOrigins: ["http://localhost:5173"],
          providers: { discovery: "demo", licensed: null },
        },
        createFakeGateway(),
        repos,
        {
          ...DEFAULT_RANKING_CONFIGURATION,
          weights: {
            school_ecosystem: 50,
            decision_maker_relationships: 25,
            k12_b2b_professional: 20,
            multi_school_experience: 15,
            evidence_strength: 10,
          }, // sums to 120
        },
      );
    }).toThrow();
  });

  it("returns empty result for no profiles", async () => {
    const repos = createFakeRepositories();
    repos.commenterProfiles.findByRun = async () => ({
      items: [],
      pagination: { limit: 100, offset: 0, total: 0, hasMore: false, nextOffset: null },
    });
    const service = new RelevanceScoringService(
      {
        appEnv: "test",
        appVersion: "test",
        requestTimeoutMs: 5000,
        defaultWorkspaceId: "ws",
        supabase: null,
        ai: {
          groq: { enabled: false, apiKey: null, baseUrl: "", model: "" },
          nvidia: { enabled: false, apiKey: null, baseUrl: "", model: "" },
          embedding: {
            enabled: false,
            providerId: null,
            modelId: null,
            baseUrl: null,
            dimensions: null,
            apiKey: null,
          },
          gatewayUrl: null,
          gatewayToken: null,
        },
        langsmith: {
          endpoint: "https://api.smith.langchain.com",
          apiKey: null,
          projectName: "linkedinedxso",
          enabled: false,
        },
        corsOrigins: ["http://localhost:5173"],
        providers: { discovery: "demo", licensed: null },
      },
      createFakeGateway(),
      repos,
    );
    const result = await service.scoreProfilesForRun(
      "workspace-1",
      "run-1",
      "demo-dataset",
      "demo",
      null,
      new Map(),
    );
    expect(result.totalProfiles).toBe(0);
    expect(result.profilesRanked).toBe(0);
    expect(result.status).toBe("completed");
  });
});

describe("RankingService", () => {
  const repos = createFakeRepositories();
  const service = new RankingService({
    commenterProfiles: repos.commenterProfiles,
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
  });

  it("ranks profiles by score descending", () => {
    const results: any = {
      runId: "run-1",
      workspaceId: "workspace-1",
      sourceId: "demo-dataset",
      status: "completed",
      startedAt: "2026-12-01T00:00:00.000Z",
      completedAt: "2026-12-01T00:00:00.000Z",
      totalProfiles: 3,
      profilesRanked: 3,
      profilesSkipped: 0,
      profilesFailed: 0,
      rankingConfiguration: DEFAULT_RANKING_CONFIGURATION,
      perProfile: [
        {
          commenterId: "p1",
          overallScore: 50,
          dimensionScores: [],
          evidenceStrength: [],
          relevanceCategory: "low",
          confidence: "medium",
          explanation: {
            summary: "",
            positiveEvidence: [],
            missingEvidence: [],
            conflictingEvidence: [],
            methodology: "",
          },
          rankingVersion: "v1",
          computedAt: "2026-12-01T00:00:00.000Z",
          warnings: [],
        },
        {
          commenterId: "p2",
          overallScore: 90,
          dimensionScores: [],
          evidenceStrength: [],
          relevanceCategory: "high",
          confidence: "high",
          explanation: {
            summary: "",
            positiveEvidence: [],
            missingEvidence: [],
            conflictingEvidence: [],
            methodology: "",
          },
          rankingVersion: "v1",
          computedAt: "2026-12-01T00:00:00.000Z",
          warnings: [],
        },
        {
          commenterId: "p3",
          overallScore: 30,
          dimensionScores: [],
          evidenceStrength: [],
          relevanceCategory: "low",
          confidence: "low",
          explanation: {
            summary: "",
            positiveEvidence: [],
            missingEvidence: [],
            conflictingEvidence: [],
            methodology: "",
          },
          rankingVersion: "v1",
          computedAt: "2026-12-01T00:00:00.000Z",
          warnings: [],
        },
      ],
      warnings: [],
      error: null,
    };
    const ranked = service.rankProfiles(results, {}, { limit: 10, offset: 0 });
    expect(ranked.items[0]!.commenterId).toBe("p2");
    expect(ranked.items[0]!.rank).toBe(1);
    expect(ranked.items[1]!.commenterId).toBe("p1");
    expect(ranked.items[1]!.rank).toBe(2);
    expect(ranked.items[2]!.commenterId).toBe("p3");
    expect(ranked.items[2]!.rank).toBe(3);
  });

  it("applies dense ranking for equal scores", () => {
    const results: any = {
      runId: "run-1",
      workspaceId: "workspace-1",
      sourceId: "demo-dataset",
      status: "completed",
      startedAt: "2026-12-01T00:00:00.000Z",
      completedAt: "2026-12-01T00:00:00.000Z",
      totalProfiles: 2,
      profilesRanked: 2,
      profilesSkipped: 0,
      profilesFailed: 0,
      rankingConfiguration: DEFAULT_RANKING_CONFIGURATION,
      perProfile: [
        {
          commenterId: "p1",
          overallScore: 80,
          dimensionScores: [],
          evidenceStrength: [],
          relevanceCategory: "high",
          confidence: "high",
          explanation: {
            summary: "",
            positiveEvidence: [],
            missingEvidence: [],
            conflictingEvidence: [],
            methodology: "",
          },
          rankingVersion: "v1",
          computedAt: "2026-12-01T00:00:00.000Z",
          warnings: [],
        },
        {
          commenterId: "p2",
          overallScore: 80,
          dimensionScores: [],
          evidenceStrength: [],
          relevanceCategory: "high",
          confidence: "high",
          explanation: {
            summary: "",
            positiveEvidence: [],
            missingEvidence: [],
            conflictingEvidence: [],
            methodology: "",
          },
          rankingVersion: "v1",
          computedAt: "2026-12-01T00:00:00.000Z",
          warnings: [],
        },
      ],
      warnings: [],
      error: null,
    };
    const ranked = service.rankProfiles(results, {}, { limit: 10, offset: 0 });
    expect(ranked.items[0]!.rank).toBe(1);
    expect(ranked.items[1]!.rank).toBe(1); // dense ranking: same score = same rank
  });

  it("paginates results", () => {
    const results: any = {
      runId: "run-1",
      workspaceId: "workspace-1",
      sourceId: "demo-dataset",
      status: "completed",
      startedAt: "2026-12-01T00:00:00.000Z",
      completedAt: "2026-12-01T00:00:00.000Z",
      totalProfiles: 5,
      profilesRanked: 5,
      profilesSkipped: 0,
      profilesFailed: 0,
      rankingConfiguration: DEFAULT_RANKING_CONFIGURATION,
      perProfile: Array.from({ length: 5 }, (_, i) => ({
        commenterId: `p${i}`,
        overallScore: 90 - i * 10,
        dimensionScores: [],
        evidenceStrength: [],
        relevanceCategory: "high",
        confidence: "high",
        explanation: {
          summary: "",
          positiveEvidence: [],
          missingEvidence: [],
          conflictingEvidence: [],
          methodology: "",
        },
        rankingVersion: "v1",
        computedAt: "2026-12-01T00:00:00.000Z",
        warnings: [],
      })),
      warnings: [],
      error: null,
    };
    const ranked = service.rankProfiles(results, {}, { limit: 2, offset: 0 });
    expect(ranked.items).toHaveLength(2);
    expect(ranked.pagination.total).toBe(5);
    expect(ranked.pagination.hasMore).toBe(true);
    expect(ranked.pagination.nextOffset).toBe(2);
  });

  it("filters by category", () => {
    const results: any = {
      runId: "run-1",
      workspaceId: "workspace-1",
      sourceId: "demo-dataset",
      status: "completed",
      startedAt: "2026-12-01T00:00:00.000Z",
      completedAt: "2026-12-01T00:00:00.000Z",
      totalProfiles: 2,
      profilesRanked: 2,
      profilesSkipped: 0,
      profilesFailed: 0,
      rankingConfiguration: DEFAULT_RANKING_CONFIGURATION,
      perProfile: [
        {
          commenterId: "p1",
          overallScore: 90,
          dimensionScores: [],
          evidenceStrength: [],
          relevanceCategory: "high",
          confidence: "high",
          explanation: {
            summary: "",
            positiveEvidence: ["Education consultant"],
            missingEvidence: [],
            conflictingEvidence: [],
            methodology: "",
          },
          rankingVersion: "v1",
          computedAt: "2026-12-01T00:00:00.000Z",
          warnings: [],
        },
        {
          commenterId: "p2",
          overallScore: 30,
          dimensionScores: [],
          evidenceStrength: [],
          relevanceCategory: "low",
          confidence: "low",
          explanation: {
            summary: "",
            positiveEvidence: [],
            missingEvidence: [],
            conflictingEvidence: [],
            methodology: "",
          },
          rankingVersion: "v1",
          computedAt: "2026-12-01T00:00:00.000Z",
          warnings: [],
        },
      ],
      warnings: [],
      error: null,
    };
    const ranked = service.rankProfiles(results, { category: "high" }, { limit: 10, offset: 0 });
    expect(ranked.items).toHaveLength(1);
    expect(ranked.items[0]!.commenterId).toBe("p1");
  });
});

describe("deterministic scoring", () => {
  it("produces identical results for same inputs", () => {
    const evaluator = new ScoringDimensionEvaluator();
    const assessment = makeAssessment();
    const enrichmentFields = {
      currentRole: "Education Consultant",
      organization: "School Advisory Ltd",
      headline: null,
      location: null,
    };

    const result1 = evaluator.evaluateDimension(
      "school_ecosystem",
      30,
      assessment,
      null,
      enrichmentFields,
    );
    const result2 = evaluator.evaluateDimension(
      "school_ecosystem",
      30,
      assessment,
      null,
      enrichmentFields,
    );

    expect(result1.score).toBe(result2.score);
    expect(result1.weightedScore).toBe(result2.weightedScore);
  });
});
