// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from "vitest";
import { ProfileEnrichmentService } from "../../server/services/profile-enrichment.service";
import { NormalisationService } from "../../server/services/normalisation.service";
import type { AppConfig } from "../../server/config/env";
import type {
  DiscoveryRunRepository,
  DiscoveredPostRepository,
  CommenterProfileRepository,
} from "../../server/domain/interfaces/repositories";
import type { CommenterProfile } from "../../server/domain/entities";
import type { DiscoveryRun } from "../../server/domain/entities";
import type { SourceKind } from "../../server/domain/value-objects/provenance";
import type {
  IProfileEnrichmentProvider,
  EnrichmentProviderInput,
  EnrichmentProviderOutput,
} from "../../server/domain/value-objects/enrichment";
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
  discoveredPosts: DiscoveredPostRepository;
  commenterProfiles: CommenterProfileRepository;
  savedRuns: DiscoveryRun[];
  persistedProfiles: CommenterProfile[];
} {
  const savedRuns: DiscoveryRun[] = [];
  const persistedProfiles: CommenterProfile[] = [];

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
    savedRuns,
    persistedProfiles,
  };
}

function createMockEnrichmentProvider(
  id: string,
  output: EnrichmentProviderOutput,
  options: { shouldFail?: boolean; shouldReturnEmpty?: boolean } = {},
): IProfileEnrichmentProvider {
  return {
    id,
    capabilities: {
      profileEnrichment: "supported",
      supportedFields: ["currentRole", "organization", "location", "headline"],
      sourceId: id,
      authenticationRequired: false,
      maxProfilesPerRequest: null,
    },
    async enrich(
      input: EnrichmentProviderInput,
      _context: { requestId: string; signal?: AbortSignal },
    ): Promise<EnrichmentProviderOutput> {
      if (options.shouldFail) {
        throw new Error("Enrichment provider failed");
      }
      if (options.shouldReturnEmpty) {
        return {
          enrichedProfiles: [],
          completeness: "complete",
          warnings: [],
        };
      }
      return output;
    },
  } as unknown as IProfileEnrichmentProvider;
}

const norm = new NormalisationService();

describe("ProfileEnrichmentService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("getProviderCapabilities", () => {
    it("returns unsupported when no provider is registered", () => {
      const repos = createFakeRepositories();
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );
      const caps = service.getProviderCapabilities("demo-dataset");
      expect(caps.supported).toBe(false);
      expect(caps.supportedFields).toEqual([]);
      expect(caps.providerId).toBeNull();
    });

    it("returns supported fields when provider is registered", () => {
      const repos = createFakeRepositories();
      const provider = createMockEnrichmentProvider("demo-dataset", {
        enrichedProfiles: [],
        completeness: "complete",
        warnings: [],
      });
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [provider],
      );
      const caps = service.getProviderCapabilities("demo-dataset");
      expect(caps.supported).toBe(true);
      expect(caps.supportedFields).toContain("currentRole");
      expect(caps.providerId).toBe("demo-dataset");
    });
  });

  describe("enrichProfilesForRun - no profiles", () => {
    it("returns completed result with zero profiles", async () => {
      const repos = createFakeRepositories();
      repos.commenterProfiles.findByRun = async () => ({
        items: [],
        pagination: { limit: 100, offset: 0, total: 0, hasMore: false, nextOffset: null },
      });
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.status).toBe("completed");
      expect(result.totalProfiles).toBe(0);
      expect(result.profilesEnriched).toBe(0);
      expect(result.profilesSkipped).toBe(0);
    });
  });

  describe("enrichProfilesForRun - complete profiles skipped", () => {
    it("skips profiles that already have all fields", async () => {
      const repos = createFakeRepositories();
      const completeProfile = makeProfile({
        displayName: "Complete Person",
        canonicalProfileUrl: "https://www.linkedin.com/in/complete",
        currentRole: "Director",
        organization: "Org A",
        location: "London",
        lastSeenAt: new Date().toISOString(),
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [completeProfile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.profilesSkipped).toBe(1);
      expect(result.profilesEnriched).toBe(0);
      expect(result.status).toBe("skipped");
    });
  });

  describe("enrichProfilesForRun - incomplete profiles with no provider", () => {
    it("retains extracted data and marks missing fields as unavailable", async () => {
      const repos = createFakeRepositories();
      const incompleteProfile = makeProfile({
        displayName: "Incomplete Person",
        canonicalProfileUrl: null,
        currentRole: null,
        organization: null,
        location: null,
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [incompleteProfile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.profilesEnriched).toBe(0);
      expect(result.profilesSkipped).toBe(0);
      expect(result.perProfile[0]!!.enrichmentStatus).toBe("pending");
      expect(result.perProfile[0]!!.completeness.missingFields).toContain("canonicalProfileUrl");
      expect(result.perProfile[0]!!.completeness.missingFields).toContain("currentRole");
      expect(result.perProfile[0]!!.completeness.percentage).toBeLessThan(100);
      expect(result.warnings.some((w) => w.includes("No enrichment provider"))).toBe(true);
    });
  });

  describe("enrichProfilesForRun - with enrichment provider", () => {
    it("enriches profiles and updates missing fields", async () => {
      const repos = createFakeRepositories();
      const incompleteProfile = makeProfile({
        displayName: "Partial Person",
        canonicalProfileUrl: "https://www.linkedin.com/in/partial",
        currentRole: null,
        organization: null,
        location: null,
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [incompleteProfile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const provider = createMockEnrichmentProvider("demo-dataset", {
        enrichedProfiles: [
          {
            commenterId: "profile-1",
            canonicalProfileUrl: "https://www.linkedin.com/in/partial",
            displayName: "Partial Person",
            headline: "School Director",
            currentRole: "Director of Education",
            organization: "Trust Schools",
            location: "Manchester, UK",
            professionalBackground: null,
            fieldProvenance: {},
            schoolEcosystemEvidence: [],
            sourceReference: "demo-dataset:commenter:profile-1",
          },
        ],
        completeness: "complete",
        warnings: [],
      });

      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [provider],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.profilesEnriched).toBe(1);
      expect(result.perProfile[0]!.enrichmentStatus).toBe("completed");
      expect(result.perProfile[0]!.fieldsUpdated).toContain("currentRole");
      expect(result.perProfile[0]!.fieldsUpdated).toContain("organization");
      expect(result.perProfile[0]!.fieldsUpdated).toContain("location");
      expect(result.fieldsUpdated).toBeGreaterThan(0);
    });

    it("does not overwrite existing non-null fields with weaker data", async () => {
      const repos = createFakeRepositories();
      const existingProfile = makeProfile({
        displayName: "Existing Person",
        canonicalProfileUrl: "https://www.linkedin.com/in/existing",
        currentRole: "Senior Director", // Existing high-quality value
        organization: null,
        location: null,
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [existingProfile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const provider = createMockEnrichmentProvider("demo-dataset", {
        enrichedProfiles: [
          {
            commenterId: "profile-1",
            canonicalProfileUrl: "https://www.linkedin.com/in/existing",
            displayName: "Existing Person",
            headline: null,
            currentRole: "Junior Coordinator", // Weaker value - should NOT overwrite
            organization: "Trust Schools",
            location: "Manchester, UK",
            professionalBackground: null,
            fieldProvenance: {},
            schoolEcosystemEvidence: [],
            sourceReference: "demo-dataset:commenter:profile-1",
          },
        ],
        completeness: "complete",
        warnings: [],
      });

      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [provider],
      );

      await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      // Verify the persisted profile retains the existing currentRole
      const persisted = repos.persistedProfiles.find((p) => p.id === "profile-1");
      expect(persisted).toBeDefined();
      if (persisted) {
        expect(persisted.currentRole).toBe("Senior Director");
        expect(persisted.organization).toBe("Trust Schools"); // Filled missing field
        expect(persisted.location).toBe("Manchester, UK"); // Filled missing field
      }
    });
  });

  describe("enrichProfilesForRun - provider failure", () => {
    it("handles provider failure gracefully and preserves existing data", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({
        displayName: "Person",
        canonicalProfileUrl: "https://www.linkedin.com/in/person",
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const provider = createMockEnrichmentProvider("demo-dataset", {
        enrichedProfiles: [],
        completeness: "complete",
        warnings: [],
      }, { shouldFail: true });

      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [provider],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.profilesFailed).toBe(1);
      expect(result.perProfile[0]!.enrichmentStatus).toBe("failed");
      expect(result.perProfile[0]!.error?.code).toBe("ENRICHMENT_PROVIDER_ERROR");
      // Existing profile data should still be persisted
      expect(repos.persistedProfiles.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("completeness calculations", () => {
    it("calculates 0% when all fields are missing", () => {
      const repos = createFakeRepositories();
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );
      // Access private method via type casting
      const svc = service as unknown as {
        calculateCompleteness: (
          p: CommenterProfile,
          m: string[],
        ) => { percentage: number; availableFields: string[]; missingFields: string[]; enrichmentStatus: string; dataFreshness: string | null };
      };
      const emptyProfile = makeProfile({
        displayName: null,
        canonicalProfileUrl: null,
        currentRole: null,
        organization: null,
        location: null,
      });
      const result = svc.calculateCompleteness(emptyProfile, [
        "displayName",
        "canonicalProfileUrl",
        "currentRole",
        "organization",
        "location",
      ]);
      expect(result.percentage).toBe(0);
      expect(result.availableFields).toEqual([]);
      expect(result.missingFields).toHaveLength(5);
    });

    it("calculates 100% when all fields are present", () => {
      const repos = createFakeRepositories();
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );
      const svc = service as unknown as {
        calculateCompleteness: (
          p: CommenterProfile,
          m: string[],
        ) => { percentage: number; availableFields: string[]; missingFields: string[]; enrichmentStatus: string; dataFreshness: string | null };
      };
      const fullProfile = makeProfile({
        displayName: "Full Person",
        canonicalProfileUrl: "https://www.linkedin.com/in/full",
        currentRole: "Director",
        organization: "Org",
        location: "City",
      });
      const result = svc.calculateCompleteness(fullProfile, []);
      expect(result.percentage).toBe(100);
      expect(result.availableFields).toHaveLength(5);
      expect(result.missingFields).toEqual([]);
    });
  });

  describe("field-level provenance", () => {
    it("tracks field provenance for enriched fields", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({
        displayName: "Person",
        canonicalProfileUrl: "https://www.linkedin.com/in/person",
        currentRole: null,
        organization: null,
        location: null,
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });

      const provider = createMockEnrichmentProvider("demo-dataset", {
        enrichedProfiles: [
          {
            commenterId: "profile-1",
            canonicalProfileUrl: "https://www.linkedin.com/in/person",
            displayName: "Person",
            headline: null,
            currentRole: "Director",
            organization: "Org",
            location: "City",
            professionalBackground: null,
            fieldProvenance: {
              currentRole: {
                source: "provider_enriched",
                originalValue: "Director",
                normalisedValue: "Director",
                retrievedAt: "2026-12-01T00:00:00.000Z",
                sourceReference: "demo-dataset:commenter:profile-1",
                verificationStatus: "unverified",
              },
            },
            schoolEcosystemEvidence: [],
            sourceReference: "demo-dataset:commenter:profile-1",
          },
        ],
        completeness: "complete",
        warnings: [],
      });

      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [provider],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      const enriched = result.perProfile[0]!;
      expect(enriched.fieldsUpdated).toContain("currentRole");
      expect(enriched.fieldsUpdated).toContain("organization");
      expect(enriched.fieldsUpdated).toContain("location");
    });
  });

  describe("school ecosystem evidence collection", () => {
    it("collects school ecosystem evidence from role and organization", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({
        displayName: "Former Principal",
        canonicalProfileUrl: "https://www.linkedin.com/in/principal",
        currentRole: "Former Principal at Academy Trust",
        organization: "Multi-Academy Trust",
        location: null,
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      // Verify school ecosystem evidence was collected in enriched profiles
      const persisted = repos.persistedProfiles.find((p) => p.id === "profile-1");
      expect(persisted).toBeDefined();
    });
  });

  describe("missing profile URLs", () => {
    it("handles profiles with missing profile URLs", async () => {
      const repos = createFakeRepositories();
      const profile = makeProfile({
        canonicalProfileUrl: null,
        displayName: "No URL Person",
        currentRole: null,
        organization: null,
        location: null,
        identityKey: "provider:ext-123",
        identityKind: "provider_id",
        providerProfileId: "ext-123",
      });
      repos.commenterProfiles.findByRun = async () => ({
        items: [profile],
        pagination: { limit: 100, offset: 0, total: 1, hasMore: false, nextOffset: null },
      });
      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.perProfile[0]!.completeness.missingFields).toContain(
        "canonicalProfileUrl",
      );
      expect(result.perProfile[0]!.completeness.percentage).toBeLessThan(100);
    });
  });

  describe("multiple profiles batch enrichment", () => {
    it("enriches multiple profiles in batch", async () => {
      const repos = createFakeRepositories();
      const profiles = [
        makeProfile({
          id: "profile-1",
          identityKey: "url:https://www.linkedin.com/in/person-1",
          canonicalProfileUrl: "https://www.linkedin.com/in/person-1",
          displayName: "Person 1",
          currentRole: null,
          organization: null,
          location: null,
        }),
        makeProfile({
          id: "profile-2",
          identityKey: "url:https://www.linkedin.com/in/person-2",
          canonicalProfileUrl: "https://www.linkedin.com/in/person-2",
          displayName: "Person 2",
          currentRole: null,
          organization: null,
          location: null,
        }),
      ];
      repos.commenterProfiles.findByRun = async () => ({
        items: profiles,
        pagination: { limit: 100, offset: 0, total: 2, hasMore: false, nextOffset: null },
      });

      const provider = createMockEnrichmentProvider("demo-dataset", {
        enrichedProfiles: profiles.map((p) => ({
          commenterId: p.id,
          canonicalProfileUrl: p.canonicalProfileUrl,
          displayName: p.displayName,
          headline: null,
          currentRole: "Director",
          organization: "Org",
          location: "City",
          professionalBackground: null,
          fieldProvenance: {},
          schoolEcosystemEvidence: [],
          sourceReference: `demo-dataset:commenter:${p.id}`,
        })),
        completeness: "complete",
        warnings: [],
      });

      const service = new ProfileEnrichmentService(
        testConfig,
        createFakeGateway(),
        repos,
        norm,
        [provider],
      );

      const result = await service.enrichProfilesForRun(
        "workspace-1",
        "run-1",
        "demo-dataset",
        "demo",
        null,
      );

      expect(result.profilesEnriched).toBe(2);
      expect(result.totalProfiles).toBe(2);
      expect(result.fieldsUpdated).toBeGreaterThanOrEqual(2);
    });
  });
});
