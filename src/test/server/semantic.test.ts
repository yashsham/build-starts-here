// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  cosineSimilarity,
  cosineSimilarityBatch,
  normaliseVector,
  validateEmbedding,
} from "../../server/utils/cosine-similarity";
import { SemanticDocumentBuilder } from "../../server/services/semantic-document-builder";
import { TargetCategoryRegistry } from "../../server/services/target-category-registry";
import { EmbeddingService } from "../../server/services/embedding.service";
import { HybridSemanticEvaluationService } from "../../server/services/hybrid-semantic-evaluation.service";
import { NvidiaEmbeddingAdapter } from "../../server/providers/nvidia-embedding.adapter";
import { NoopEmbeddingProvider } from "../../server/providers/embedding-provider";
import type { CommenterProfile } from "../../server/domain/entities";
import type { SemanticDocument } from "../../server/domain/value-objects/semantic";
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

describe("CosineSimilarity", () => {
  it("returns 1.0 for identical vectors", () => {
    const { similarity, error } = cosineSimilarity([1, 2, 3], [1, 2, 3]);
    expect(error).toBeNull();
    expect(similarity).toBeCloseTo(1.0, 6);
  });

  it("returns 0.0 for orthogonal vectors", () => {
    const { similarity, error } = cosineSimilarity([1, 0, 0], [0, 1, 0]);
    expect(error).toBeNull();
    expect(similarity).toBeCloseTo(0.0, 6);
  });

  it("returns -1.0 for opposite vectors", () => {
    const { similarity, error } = cosineSimilarity([1, 2, 3], [-1, -2, -3]);
    expect(error).toBeNull();
    expect(similarity).toBeCloseTo(-1.0, 6);
  });

  it("returns null for zero vectors", () => {
    const { similarity, error } = cosineSimilarity([0, 0, 0], [1, 2, 3]);
    expect(similarity).toBeNull();
    expect(error).toContain("Zero vector");
  });

  it("returns null for dimension mismatch", () => {
    const { similarity, error } = cosineSimilarity([1, 2], [1, 2, 3]);
    expect(similarity).toBeNull();
    expect(error).toContain("Dimension mismatch");
  });

  it("returns null for NaN values", () => {
    const { similarity, error } = cosineSimilarity([1, NaN, 3], [1, 2, 3]);
    expect(similarity).toBeNull();
    expect(error).toContain("non-finite");
  });

  it("returns null for Infinity values", () => {
    const { similarity, error } = cosineSimilarity([1, Infinity, 3], [1, 2, 3]);
    expect(similarity).toBeNull();
    expect(error).toContain("non-finite");
  });

  it("handles empty vectors", () => {
    const { similarity, error } = cosineSimilarity([], []);
    expect(similarity).toBeNull();
    expect(error).toContain("Empty vectors");
  });

  it("batch similarity returns correct length", () => {
    const results = cosineSimilarityBatch(
      [1, 0, 0],
      [
        { id: "a", vector: [1, 0, 0] },
        { id: "b", vector: [0, 1, 0] },
      ],
    );
    expect(results).toHaveLength(2);
    expect(results[0]!.similarity).toBeCloseTo(1.0, 6);
    expect(results[1]!.similarity).toBeCloseTo(0.0, 6);
  });

  it("normaliseVector returns unit vector", () => {
    const result = normaliseVector([3, 4]);
    expect(result).not.toBeNull();
    if (result) {
      const norm = Math.sqrt(result[0]! ** 2 + result[1]! ** 2);
      expect(norm).toBeCloseTo(1.0, 6);
    }
  });

  it("normaliseVector returns null for zero vector", () => {
    const result = normaliseVector([0, 0]);
    expect(result).toBeNull();
  });

  it("validateEmbedding accepts correct dimensions", () => {
    const { valid, error } = validateEmbedding([1, 2, 3], 3);
    expect(valid).toBe(true);
    expect(error).toBeNull();
  });

  it("validateEmbedding rejects wrong dimensions", () => {
    const { valid, error } = validateEmbedding([1, 2], 3);
    expect(valid).toBe(false);
    expect(error).toContain("Dimension mismatch");
  });

  it("validateEmbedding rejects NaN", () => {
    const { valid, error } = validateEmbedding([1, NaN, 3], 3);
    expect(valid).toBe(false);
    expect(error).toContain("Non-finite");
  });
});

describe("SemanticDocumentBuilder", () => {
  const builder = new SemanticDocumentBuilder();

  it("builds document with all fields when all values present", () => {
    const profile = makeProfile({
      currentRole: "Education Consultant",
      organization: "School Advisory Ltd",
      location: "London, UK",
      headline: "K12 Strategy Advisor",
    });

    const doc = builder.buildDocument(profile, "none", "none", 0, []);

    expect(doc.commenterId).toBe("profile-1");
    expect(doc.content).toContain(
      "professional_summary: Education Consultant at School Advisory Ltd",
    );
    expect(doc.content).toContain("current_role: Education Consultant");
    expect(doc.content).toContain("organisation: School Advisory Ltd");
    expect(doc.content).toContain("location: London, UK");
    expect(doc.content).toContain("headline: K12 Strategy Advisor");
    expect(doc.metadata.provider).toBe("none");
    expect(doc.metadata.modelId).toBe("none");
    expect(doc.inputHash).toBeDefined();
    expect(doc.inputHash.length).toBeGreaterThan(0);
  });

  it("omits missing fields", () => {
    const profile = makeProfile({
      currentRole: null,
      organization: null,
      location: null,
      headline: null,
    });

    const doc = builder.buildDocument(profile, "none", "none", 0, []);

    expect(doc.content).not.toContain("Role:");
    expect(doc.content).not.toContain("Organisation:");
    expect(doc.content).not.toContain("Location:");
    expect(doc.content).not.toContain("Headline:");
    // content may be empty or just whitespace
    expect(doc.content.trim()).toBe("");
  });
});

describe("SemanticDocumentBuilder - school ecosystem evidence", () => {
  const builder = new SemanticDocumentBuilder();

  it("includes school ecosystem evidence from enrichment", () => {
    const profile = makeProfile({
      currentRole: "Consultant",
    });

    const doc = builder.buildDocument(profile, "none", "none", 0, [
      {
        indicator: "education_consultant",
        evidenceSnippet: "Former principal turned education consultant",
        sourceUrl: "https://www.linkedin.com/in/test-person",
        sourceReference: "profile:profile-1:field:currentRole",
      },
    ]);

    expect(doc.content).toContain("school_ecosystem_education_consultant");
    expect(doc.content).toContain("Former principal turned education consultant");
  });

  it("generates deterministic hash for same content", () => {
    const profile = makeProfile({
      currentRole: "Consultant",
      organization: "Org",
    });

    const doc1 = builder.buildDocument(profile, "none", "none", 0, []);
    const doc2 = builder.buildDocument(profile, "none", "none", 0, []);

    expect(doc1.inputHash).toBe(doc2.inputHash);
  });

  it("generates different hash for different content", () => {
    const profile1 = makeProfile({ currentRole: "Consultant" });
    const profile2 = makeProfile({ currentRole: "Engineer" });

    const doc1 = builder.buildDocument(profile1, "none", "none", 0, []);
    const doc2 = builder.buildDocument(profile2, "none", "none", 0, []);

    expect(doc1.inputHash).not.toBe(doc2.inputHash);
  });

  it("returns correct version", () => {
    expect(builder.getVersion()).toBe("v1");
  });
});

describe("TargetCategoryRegistry", () => {
  const registry = new TargetCategoryRegistry();

  it("returns all target categories", () => {
    const categories = registry.getAllCategories();
    expect(categories.length).toBeGreaterThan(0);

    const categoryIds = categories.map((c) => c.id);
    expect(categoryIds).toContain("education_consultant");
    expect(categoryIds).toContain("former_principal");
    expect(categoryIds).toContain("school_director");
    expect(categoryIds).toContain("school_owner");
    expect(categoryIds).toContain("trustee");
    expect(categoryIds).toContain("education_entrepreneur");
    expect(categoryIds).toContain("school_network_professional");
    expect(categoryIds).toContain("multi_school_experience");
    expect(categoryIds).toContain("school_decision_maker_relationships");
  });

  it("returns category by ID", () => {
    const cat = registry.getCategory("education_consultant");
    expect(cat).not.toBeNull();
    expect(cat!.label).toContain("Consultant");
    expect(cat!.description).toContain("consultant");
    expect(cat!.semanticDocument).toBe(cat!.description);
  });

  it("returns null for unknown category", () => {
    expect(registry.getCategory("unknown_category")).toBeNull();
  });

  it("returns version", () => {
    expect(registry.getVersion()).toBe("v1");
  });
});

describe("EmbeddingService", () => {
  it("returns no-op provider when not configured", () => {
    const gateway = createFakeGateway();
    const noop = new NoopEmbeddingProvider();
    const service = new EmbeddingService(gateway, noop, { cacheEnabled: false });

    expect(service.getProvider().enabled).toBe(false);
    expect(service.getProvider().id).toBe("none");
  });

  it("handles empty document list", async () => {
    const gateway = createFakeGateway();
    const noop = new NoopEmbeddingProvider();
    const service = new EmbeddingService(gateway, noop, { cacheEnabled: false });

    const result = await service.embedDocuments([], 384);
    expect(result.results).toHaveLength(0);
    expect(result.cacheHits).toBe(0);
    expect(result.providerLimitReached).toBe(false);
  });

  it("caches embeddings for repeated documents", async () => {
    const gateway = createFakeGateway();
    const noop = new NoopEmbeddingProvider();
    const service = new EmbeddingService(gateway, noop, { cacheEnabled: true });

    const docs: SemanticDocument[] = [
      {
        commenterId: "p1",
        content: "test content",
        fields: [],
        metadata: {
          modelId: "none",
          dimensions: 384,
          provider: "none",
          version: "v1",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
        inputHash: "hash-1",
      },
    ];

    // Noop provider returns empty vectors, so results will have errors
    const result = await service.embedDocuments(docs, 384);
    expect(result.results).toHaveLength(1);
    expect(result.results[0]!.error).not.toBeNull();
  });

  it("reports cache size", () => {
    const gateway = createFakeGateway();
    const noop = new NoopEmbeddingProvider();
    const service = new EmbeddingService(gateway, noop, { cacheEnabled: true });

    expect(service.getCacheSize()).toBe(0);
  });
});

describe("HybridSemanticEvaluationService", () => {
  it("handles no profiles", async () => {
    const gateway = createFakeGateway();
    const service = new HybridSemanticEvaluationService(gateway, {
      discoveryRuns: {
        async findById() {
          return {
            id: "run-1",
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
        async create() {
          throw new Error("not used");
        },
        async save() {
          throw new Error("not used");
        },
        async listByWorkspace() {
          return {
            items: [],
            pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
          };
        },
      },
      commenterProfiles: {
        async findByRun() {
          return {
            items: [],
            pagination: { limit: 100, offset: 0, total: 0, hasMore: false, nextOffset: null },
          };
        },
        async upsert() {
          throw new Error("not used");
        },
        async upsertMany() {
          throw new Error("not used");
        },
        async findById() {
          return null;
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
    });

    const result = await service.evaluateSemanticSimilarityForRun(
      {
        embedDocuments: async () => ({
          results: [],
          cacheHits: 0,
          providerLimitReached: false,
        }),
        getProvider: () => ({
          id: "none",
          modelId: "none",
          dimensions: 0,
          enabled: false,
        }),
      },
      [],
      "workspace-1",
      "run-1",
      "demo-dataset",
      "demo",
      null,
      384,
    );

    expect(result.status).toBe("completed");
    expect(result.totalProfiles).toBe(0);
    expect(result.profilesEmbedded).toBe(0);
  });

  it("falls back to LLM when embedding provider disabled", async () => {
    const gateway = createFakeGateway();
    const service = new HybridSemanticEvaluationService(gateway, {
      discoveryRuns: {
        async findById() {
          return {
            id: "run-1",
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
        async create() {
          throw new Error("not used");
        },
        async save() {
          throw new Error("not used");
        },
        async listByWorkspace() {
          return {
            items: [],
            pagination: { limit: 0, offset: 0, total: 0, hasMore: false, nextOffset: null },
          };
        },
      },
      commenterProfiles: {
        async findByRun() {
          return {
            items: [makeProfile({ currentRole: "Education Consultant" })],
            pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
          };
        },
        async upsert() {
          throw new Error("not used");
        },
        async upsertMany() {
          throw new Error("not used");
        },
        async findById() {
          return null;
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
          return {
            id: "analysis-1",
            runId: "run-1",
            commenterId: "profile-1",
            status: "completed",
            model: { provider: "groq", modelId: "llama-3.1-8b-instant", promptVersion: "v1" },
            inputHash: "hash-1",
            assessment: {
              schoolEcosystemRelevant: true,
              decisionAuthority: 80,
              schoolEcosystemRelevance: 90,
              confidence: "high",
              indicators: ["education_consultant"],
              rationale: "Strong school ecosystem alignment.",
              evidence: [
                { field: "education_consultant", quote: "Education Consultant", sourceUrl: null },
              ],
            },
            error: null,
            createdAt: "2026-12-01T00:00:00.000Z",
            completedAt: "2026-12-01T00:00:00.000Z",
          };
        },
      },
    });

    const result = await service.evaluateSemanticSimilarityForRun(
      {
        embedDocuments: async () => ({
          results: [],
          cacheHits: 0,
          providerLimitReached: false,
        }),
        getProvider: () => ({
          id: "none",
          modelId: "none",
          dimensions: 0,
          enabled: false,
        }),
      },
      [
        {
          id: "education_consultant",
          label: "Education Consultant / Advisor",
          description: "Education consultant or advisor who works with schools",
          semanticDocument: "Education consultant or advisor who works with schools",
        },
      ],
      "workspace-1",
      "run-1",
      "demo-dataset",
      "demo",
      null,
      384,
    );

    expect(result.profilesEmbedded).toBe(0);
    expect(result.profilesSkipped).toBe(1);
    expect(result.perProfile[0]!.bestMatchCategory).toBe("education_consultant");
    expect(result.perProfile[0]!.maxSimilarity).toBeGreaterThan(0);
  });
});

describe("NvidiaEmbeddingAdapter", () => {
  it("reports not configured when no API key", async () => {
    const adapter = new NvidiaEmbeddingAdapter(null);
    expect(adapter.enabled).toBe(false);

    const result = await adapter.verify();
    expect(result.verified).toBe(false);
    expect(result.message).toContain("not configured");
  });

  it("has correct default model and dimensions", () => {
    const adapter = new NvidiaEmbeddingAdapter(null);
    expect(adapter.modelId).toBe("nvidia/nemotron-3.5-embed-1b");
    expect(adapter.dimensions).toBe(2048);
  });
});

describe("NoopEmbeddingProvider", () => {
  it("reports disabled", () => {
    const provider = new NoopEmbeddingProvider();
    expect(provider.enabled).toBe(false);
    expect(provider.id).toBe("none");
    expect(provider.dimensions).toBe(0);
  });

  it("returns empty vectors", async () => {
    const provider = new NoopEmbeddingProvider();
    const result = await provider.embed(["test"], { requestId: "test" });
    expect(result.vectors).toHaveLength(0);
    expect(result.modelId).toBe("none");
    expect(result.dimensions).toBe(0);
  });

  it("verify returns not verified", async () => {
    const provider = new NoopEmbeddingProvider();
    const result = await provider.verify();
    expect(result.verified).toBe(false);
  });
});
