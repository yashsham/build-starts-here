/**
 * Profile Enrichment Service - Prompt 08.
 *
 * Transforms extracted commenter records into consistent, structured
 * professional profiles containing available information:
 *  - Full name, LinkedIn profile URL, current role, organisation, location
 *  - Professional background, source evidence, data completeness, enrichment status
 *
 * Pipeline:
 *  1. Retrieve deduplicated commenter profiles for a run
 *  2. Check existing profile completeness
 *  3. Identify missing or outdated fields
 *  4. Query an authorised enrichment provider if configured
 *  5. Validate returned information
 *  6. Normalise professional fields
 *  7. Attach source provenance and retrieval timestamps
 *  8. Update records without overwriting better-quality information
 *  9. Calculate profile completeness
 * 10. Persist enrichment status
 *
 * Compliance: only uses authorised configured sources. No scraping,
 * no unauthorized LinkedIn access. Never fabricates professional information.
 * Never infers employment or school relationships without evidence. Never
 * overwrites reliable data with weaker information. Never treats missing
 * data as negative relevance. Preserves source provenance and
 * post-commenter relationships.
 */

import type { AppConfig } from "../config/env";
import type { CommenterProfile, DiscoveredPost } from "../domain/entities";
import type { SourceKind, SourceProvenance } from "../domain/value-objects/provenance";
import type {
  EnrichmentStatus,
  EnrichedCommenterProfile,
  FieldProvenance,
  FieldSource,
  FieldVerificationStatus,
  IProfileEnrichmentProvider,
  EnrichmentProviderInput,
  EnrichmentProviderOutput,
  ProfileCompleteness,
  ProfileEnrichmentResult,
  AggregatedProfileEnrichmentResult,
  SchoolEcosystemEvidence,
} from "../domain/value-objects/enrichment";
import type {
  CommenterProfileRepository,
  DiscoveryRunRepository,
  DiscoveredPostRepository,
} from "../domain/interfaces/repositories";
import type { SupabaseGateway } from "../domain/interfaces/services";
import type { NormalisedUrl } from "../domain/value-objects/acquisition";
import {
  ConfigurationError,
  DependencyError,
  ValidationError,
} from "../utils/errors";
import { withTimeout } from "../utils/retry";
import { mapWithConcurrency } from "../utils/concurrency";
import { SystemClock } from "../utils/clock";
import { NormalisationService } from "./normalisation.service";
import {
  resolveProfileIdentity,
  canonicalizeProfileUrl,
  type ProfileIdentity,
} from "../domain/value-objects/identity";
import { buildCommenterProvenance, sourceIdToKind } from "../utils/commenter-identity";

const MAX_ENRICHMENT_PAGES = 10;
const MAX_ENRICHMENT_CONCURRENCY = 3;
const PROVIDER_TIMEOUT_MS = 10000;
const STALENESS_THRESHOLD_MS = 24 * 60 * 60 * 1000; // 24 hours

// Completeness weights per field (must sum to 100)
const COMPLETENESS_WEIGHTS: Record<string, number> = {
  displayName: 20,
  canonicalProfileUrl: 20,
  currentRole: 20,
  organization: 20,
  location: 20,
};

const REQUIRED_FIELDS = [
  "displayName",
  "canonicalProfileUrl",
  "currentRole",
  "organization",
  "location",
];

// School ecosystem indicator keywords for evidence collection only.
// Never used for automatic classification.
const SCHOOL_ECOSYSTEM_KEYWORDS: Record<string, string[]> = {
  education_consultant: [
    "education consultant",
    "educational consultant",
    "school consultant",
    "advisor",
  ],
  former_principal: ["former principal", "ex-principal", "retired principal"],
  school_director: ["school director", "director of schools"],
  school_owner: ["school owner", "owner of school", "founder of school"],
  trustee: ["trustee", "board of trustees", "school board"],
  education_entrepreneur: [
    "education entrepreneur",
    "edtech founder",
    "education startup",
  ],
  school_network_professional: [
    "school network",
    "multi-academy trust",
    "academy trust",
    "school group",
  ],
  multi_school_experience: [
    "multiple schools",
    "several schools",
    "group of schools",
    "network of schools",
  ],
  school_decision_maker_relationships: [
    "school decision maker",
    "headteacher relationships",
    "principal relationships",
    "school leaders",
  ],
};

function nowIso(): string {
  return new Date().toISOString();
}

function buildProvenance(
  sourceId: string,
  sourceKind: SourceKind,
  providerId: string | null,
  method: string,
  refs: string[] = [],
): SourceProvenance {
  return {
    sourceId,
    sourceKind,
    providerId,
    retrievedAt: nowIso(),
    extractionMethod: method,
    evidenceRefs: refs,
  };
}

function isStale(lastEnrichedAt: string | null): boolean {
  if (!lastEnrichedAt) return true;
  const elapsed = Date.now() - new Date(lastEnrichedAt).getTime();
  return elapsed > STALENESS_THRESHOLD_MS;
}

export class ProfileEnrichmentService {
  private readonly config: AppConfig;
  private readonly supabase: SupabaseGateway;
  private readonly normalisation: NormalisationService;
  private readonly clock: SystemClock;
  private readonly discoveryRunRepository: DiscoveryRunRepository;
  private readonly discoveredPostRepository: DiscoveredPostRepository;
  private readonly commenterProfileRepository: CommenterProfileRepository;

  private readonly providers: Map<string, IProfileEnrichmentProvider>;

  constructor(
    config: AppConfig,
    supabase: SupabaseGateway,
    repositories: {
      discoveryRuns: DiscoveryRunRepository;
      discoveredPosts: DiscoveredPostRepository;
      commenterProfiles: CommenterProfileRepository;
    },
    normalisation: NormalisationService,
    providers: Iterable<IProfileEnrichmentProvider> = [],
  ) {
    this.config = config;
    this.supabase = supabase;
    this.normalisation = normalisation;
    this.clock = new SystemClock();
    this.discoveryRunRepository = repositories.discoveryRuns;
    this.discoveredPostRepository = repositories.discoveredPosts;
    this.commenterProfileRepository = repositories.commenterProfiles;

    this.providers = new Map();
    for (const provider of providers) {
      this.providers.set(provider.id, provider);
    }
  }

  /** Register a profile enrichment provider. */
  registerProvider(provider: IProfileEnrichmentProvider): void {
    this.providers.set(provider.id, provider);
  }

  /** Get a registered enrichment provider by ID. */
  getProvider(id: string): IProfileEnrichmentProvider | undefined {
    return this.providers.get(id);
  }

  /**
   * Get enrichment provider capabilities for a given source.
   * Returns "unsupported" when no provider is configured or verified.
   */
  getProviderCapabilities(sourceId: string): {
    supported: boolean;
    supportedFields: string[];
    providerId: string | null;
  } {
    const provider = this.providers.get(sourceId);
    if (!provider) {
      return { supported: false, supportedFields: [], providerId: null };
    }
    return {
      supported:
        provider.capabilities.profileEnrichment === "supported" ||
        provider.capabilities.profileEnrichment === "unknown",
      supportedFields: provider.capabilities.supportedFields ?? [],
      providerId: provider.id,
    };
  }

  /**
   * Enrich all commenter profiles for a discovery run.
   *
   * Steps:
   *  1. Retrieve deduplicated commenter profiles for the run
   *  2. Check existing completeness; skip profiles that are complete and fresh
   *  3. Identify missing/outdated fields per profile
   *  4. Query authorised enrichment provider if configured
   *  5. Validate and normalise returned fields
   *  6. Merge with existing (fill-missing-only; never overwrite better data)
   *  7. Attach field-level provenance and timestamps
   *  8. Calculate completeness
   *  9. Persist enrichment status
   * 10. Return aggregated results
   */
  async enrichProfilesForRun(
    workspaceId: string,
    runId: string,
    sourceId: string,
    sourceKind: SourceKind,
    providerId: string | null,
  ): Promise<AggregatedProfileEnrichmentResult> {
    const startedAt = nowIso();

    // Load the run to preserve fields when saving counts.
    const existingRun = await this.discoveryRunRepository.findById(runId);
    if (!existingRun) {
      throw new DependencyError(`Discovery run "${runId}" not found.`);
    }

    // Step 1: Retrieve commenter profiles for the run (full pagination).
    const profiles: CommenterProfile[] = [];
    let offset = 0;
    const limit = 100;
    let hasMore = true;

    while (hasMore) {
      const page = await this.commenterProfileRepository.findByRun(runId, {
        limit,
        offset,
      });
      profiles.push(...page.items);
      hasMore = page.pagination.hasMore;
      offset += page.items.length;
    }

    if (profiles.length === 0) {
      const completedAt = nowIso();
      return this.buildAggregatedResult(
        runId,
        workspaceId,
        sourceId,
        "completed",
        startedAt,
        completedAt,
        0,
        0,
        0,
        0,
        0,
        0,
        false,
        [],
        [],
        null,
      );
    }

    // Step 2-3: Assess completeness and identify missing fields per profile.
    const profileAssessments = profiles.map((p) => {
      const missing = this.identifyMissingFields(p);
      const completeness = this.calculateCompleteness(p, missing);
      const isStaleProfile = isStale(p.lastSeenAt);
      const needsEnrichment =
        missing.length > 0 || isStaleProfile;
      return {
        profile: p,
        missingFields: missing,
        completeness,
        needsEnrichment,
      };
    });

    const profilesNeedingEnrichment = profileAssessments.filter(
      (a) => a.needsEnrichment,
    );
    const profilesSkipped = profileAssessments.length - profilesNeedingEnrichment.length;

    // Step 4: Query authorised enrichment provider if configured.
    const provider = this.providers.get(sourceId);
    const providerConfigured =
      provider &&
      (provider.capabilities.profileEnrichment === "supported" ||
        provider.capabilities.profileEnrichment === "unknown");

    const enrichedResults: ProfileEnrichmentResult[] = [];
    let totalProfilesEnriched = 0;
    let totalProfilesFailed = 0;
    let totalFieldsUpdated = 0;
    let providerLimitReached = false;
    const warnings: string[] = [];

    if (providerConfigured && profilesNeedingEnrichment.length > 0) {
      const { results: enrichmentResults, providerLimitReached: plr } =
        await this.enrichWithProvider(
          profilesNeedingEnrichment,
          runId,
          workspaceId,
          sourceId,
          sourceKind,
          provider,
          providerId,
        );
      providerLimitReached = plr;

      for (const result of enrichmentResults) {
        if (result.error) {
          totalProfilesFailed += 1;
          warnings.push(...result.warnings);
          // Preserve existing profile data; enrichment failure is not fatal.
          enrichedResults.push(result);
          continue;
        }

        totalProfilesEnriched += 1;
        totalFieldsUpdated += result.fieldsUpdated.length;
        warnings.push(...result.warnings);
        enrichedResults.push(result);
      }

      // Check if provider indicated limits
      const anyPartial = enrichmentResults.some(
        (r) => r.enrichmentStatus === "partial" || r.enrichmentStatus === "failed",
      );
      if (anyPartial) providerLimitReached = true;
    } else if (profilesNeedingEnrichment.length > 0) {
      // No enrichment provider configured: retain extracted info, mark fields unavailable.
      warnings.push(
        "No enrichment provider configured. Retaining extracted profile data; missing fields remain unavailable.",
      );
      for (const assessment of profilesNeedingEnrichment) {
        enrichedResults.push(this.buildNoProviderResult(assessment.profile));
      }
    }

    // For profiles that didn't need enrichment, add skipped results.
    for (const assessment of profileAssessments) {
      if (!assessment.needsEnrichment) {
        enrichedResults.push(this.buildSkippedResult(assessment.profile, assessment.completeness));
      }
    }

    // Step 8-10: Merge enriched fields (fill-missing-only), calculate completeness, persist.
    const persistedProfiles: EnrichedCommenterProfile[] = [];
    let profilesUpserted = 0;

    for (const result of enrichedResults) {
      const assessment = profileAssessments.find((a) => a.profile.id === result.commenterId);
      const baseProfile = assessment?.profile;

      if (!baseProfile) continue;

      let mergedProfile: CommenterProfile = baseProfile;

      if (!result.error && result.fieldsUpdated.length > 0) {
        // Build merged profile with enrichment data (fill-missing-only).
        mergedProfile = this.mergeEnrichmentIntoProfile(baseProfile, result);
      }

      const enriched: EnrichedCommenterProfile = this.buildEnrichedProfile(
        mergedProfile,
        result,
        sourceId,
        sourceKind,
        providerId,
      );
      persistedProfiles.push(enriched);

      // Persist (upsert preserves existing non-null facts).
      try {
        await this.commenterProfileRepository.upsert(mergedProfile);
        profilesUpserted += 1;
      } catch (error) {
        warnings.push(
          `Profile persistence failed for ${result.commenterId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    // Calculate overall status.
    const completedAt = nowIso();
    const hasAnyFailure = totalProfilesFailed > 0;
    const allSkipped = profilesSkipped === profiles.length;
    const overallStatus: EnrichmentStatus = allSkipped
      ? "skipped"
      : hasAnyFailure
      ? "partial"
      : "completed";

    const completenessAverage =
      persistedProfiles.length > 0
        ? Math.round(
            persistedProfiles.reduce((sum, p) => sum + p.completeness.percentage, 0) /
              persistedProfiles.length,
          )
        : 0;

    return this.buildAggregatedResult(
      runId,
      workspaceId,
      sourceId,
      overallStatus,
      startedAt,
      completedAt,
      profiles.length,
      totalProfilesEnriched,
      profilesSkipped,
      totalProfilesFailed,
      totalFieldsUpdated,
      completenessAverage,
      providerLimitReached,
      enrichedResults,
      warnings,
      null,
    );
  }

  /**
   * Enrich a subset of profiles using the configured provider.
   */
  private async enrichWithProvider(
    assessments: Array<{
      profile: CommenterProfile;
      missingFields: string[];
      completeness: ProfileCompleteness;
      needsEnrichment: boolean;
    }>,
    runId: string,
    workspaceId: string,
    sourceId: string,
    sourceKind: SourceKind,
    provider: IProfileEnrichmentProvider,
    providerId: string | null,
  ): Promise<{ results: ProfileEnrichmentResult[]; providerLimitReached: boolean }> {
    const input: EnrichmentProviderInput = {
      profileUrls: assessments
        .map((a) => a.profile.canonicalProfileUrl)
        .filter((u): u is string => u !== null),
      commenterIds: assessments.map((a) => a.profile.id),
      existingProfiles: assessments.map((a) => ({
        commenterId: a.profile.id,
        canonicalProfileUrl: a.profile.canonicalProfileUrl,
        displayName: a.profile.displayName,
        currentRole: a.profile.currentRole,
        organization: a.profile.organization,
        location: a.profile.location,
        headline: a.profile.headline,
        missingFields: a.missingFields,
      })),
    };

    let output: EnrichmentProviderOutput;
    try {
      output = await withTimeout(
        (signal) =>
          provider.enrich(input, { requestId: runId, signal }),
        PROVIDER_TIMEOUT_MS,
        `Profile enrichment timed out for source "${sourceId}"`,
      );
    } catch (error) {
      return {
        results: assessments.map((a) => ({
          commenterId: a.profile.id,
          identityKey: a.profile.identityKey,
          enrichmentStatus: "failed",
          completeness: a.completeness,
          fieldsUpdated: [],
          fieldsSkipped: a.missingFields,
          schoolEcosystemEvidence: [],
          warnings: [
            `Provider enrichment failed: ${error instanceof Error ? error.message : String(error)}`,
          ],
          error: {
            code: "ENRICHMENT_PROVIDER_ERROR",
            message: error instanceof Error ? error.message : "Profile enrichment failed.",
          },
        })),
        providerLimitReached: true,
      };
    }

    const providerLimitReached =
      output.completeness === "partial" || output.completeness === "unknown";

    const enrichedById = new Map(
      output.enrichedProfiles.map((e) => [e.commenterId, e]),
    );

    return {
      results: assessments.map((a) => {
        const enriched = enrichedById.get(a.profile.id);
        if (!enriched) {
          return {
            commenterId: a.profile.id,
            identityKey: a.profile.identityKey,
            enrichmentStatus: "skipped",
            completeness: a.completeness,
            fieldsUpdated: [],
            fieldsSkipped: a.missingFields,
            schoolEcosystemEvidence: [],
            warnings: output.warnings,
            error: null,
          };
        }

        // Validate and normalise returned fields.
        const fieldsUpdated: string[] = [];
        const validated: Record<string, unknown> = {};

        const candidateFields = [
          "displayName",
          "headline",
          "currentRole",
          "organization",
          "location",
          "professionalBackground",
          "canonicalProfileUrl",
        ] as const;

        for (const field of candidateFields) {
          const value = (enriched as unknown as Record<string, unknown>)[field];
          if (value === undefined || value === null) continue;

          const normalised = this.normaliseField(field, value);
          if (normalised !== null && normalised !== undefined) {
            validated[field] = normalised;
            fieldsUpdated.push(field);
          }
        }

        return {
          commenterId: a.profile.id,
          identityKey: a.profile.identityKey,
          enrichmentStatus: "completed",
          completeness: a.completeness, // Will be recalculated after merge
          fieldsUpdated,
          fieldsSkipped: a.missingFields.filter((f) => !fieldsUpdated.includes(f)),
          schoolEcosystemEvidence: enriched.schoolEcosystemEvidence,
          warnings: output.warnings,
          error: null,
          // Attach validated data for the merge step
          _validatedData: validated,
          _fieldProvenance: enriched.fieldProvenance,
        } as ProfileEnrichmentResult & {
          _validatedData: Record<string, unknown>;
          _fieldProvenance: Record<string, FieldProvenance>;
        };
      }),
      providerLimitReached,
    };
  }

  /**
   * Identify missing fields for a profile.
   */
  private identifyMissingFields(profile: CommenterProfile): string[] {
    const missing: string[] = [];
    if (!profile.displayName) missing.push("displayName");
    if (!profile.canonicalProfileUrl) missing.push("canonicalProfileUrl");
    if (!profile.currentRole) missing.push("currentRole");
    if (!profile.organization) missing.push("organization");
    if (!profile.location) missing.push("location");
    return missing;
  }

  /**
   * Calculate completeness percentage for a profile.
   */
  private calculateCompleteness(
    profile: CommenterProfile,
    missingFields: string[],
  ): ProfileCompleteness {
    const availableFields = REQUIRED_FIELDS.filter((f) => !missingFields.includes(f));
    const totalWeight = Object.values(COMPLETENESS_WEIGHTS).reduce(
      (sum, w) => sum + w,
      0,
    );
    const availableWeight = availableFields.reduce(
      (sum, f) => sum + (COMPLETENESS_WEIGHTS[f] ?? 0),
      0,
    );
    const percentage = totalWeight > 0 ? Math.round((availableWeight / totalWeight) * 100) : 0;

    let enrichmentStatus: EnrichmentStatus = "completed";
    if (missingFields.length === REQUIRED_FIELDS.length) enrichmentStatus = "pending";
    else if (missingFields.length > 0) enrichmentStatus = "partial";

    return {
      percentage,
      availableFields,
      missingFields,
      enrichmentStatus,
      dataFreshness: profile.lastSeenAt ?? null,
    };
  }

  /**
   * Normalise a single field value. Preserves original values separately.
   */
  private normaliseField(field: string, value: unknown): unknown {
    if (value === null || value === undefined) return null;
    if (typeof value !== "string") return value;

    switch (field) {
      case "displayName":
      case "headline":
      case "currentRole":
      case "organization":
      case "location":
        return this.normalisation.normaliseName(value);
      case "canonicalProfileUrl": {
        const urlResult = this.normalisation.normaliseUrl(value);
        if (urlResult.url && urlResult.isProfileUrl) {
          return canonicalizeProfileUrl(urlResult.url) ?? null;
        }
        return null;
      }
      case "professionalBackground":
        return this.normalisation.normaliseName(value);
      default:
        return value;
    }
  }

  /**
   * Merge enrichment data into an existing profile (fill-missing-only).
   * Never overwrites existing non-null facts with weaker data.
   */
  private mergeEnrichmentIntoProfile(
    base: CommenterProfile,
    result: ProfileEnrichmentResult & {
      _validatedData?: Record<string, unknown>;
    },
  ): CommenterProfile {
    const validated = result._validatedData ?? {};
    return {
      ...base,
      displayName: base.displayName ?? (validated["displayName"] as string | null) ?? null,
      headline: base.headline ?? (validated["headline"] as string | null) ?? null,
      currentRole: base.currentRole ?? (validated["currentRole"] as string | null) ?? null,
      organization:
        base.organization ?? (validated["organization"] as string | null) ?? null,
      location: base.location ?? (validated["location"] as string | null) ?? null,
      providerProfileId:
        base.providerProfileId ?? (validated["providerProfileId"] as string | null) ?? null,
      canonicalProfileUrl:
        base.canonicalProfileUrl ??
        (validated["canonicalProfileUrl"] as string | null) ??
        null,
      lastSeenAt: nowIso(),
    };
  }

  /**
   * Build an EnrichedCommenterProfile from a base profile and enrichment result.
   */
  private buildEnrichedProfile(
    base: CommenterProfile,
    result: ProfileEnrichmentResult & {
      _fieldProvenance?: Record<string, FieldProvenance>;
    },
    sourceId: string,
    sourceKind: SourceKind,
    providerId: string | null,
  ): EnrichedCommenterProfile {
    const missing = this.identifyMissingFields(base);
    const completeness = this.calculateCompleteness(base, missing);

    const fieldProvenance: Record<string, FieldProvenance> = result._fieldProvenance ?? {};

    // Add provenance for fields that were not enriched (marked as source_provided or unavailable).
    const allFields: string[] = [
      "displayName",
      "headline",
      "currentRole",
      "organization",
      "location",
      "canonicalProfileUrl",
      "professionalBackground",
    ];
    for (const field of allFields) {
      if (!(field in fieldProvenance)) {
        const value = (base as unknown as Record<string, unknown>)[field];
        fieldProvenance[field] = {
          source: value ? ("source_provided" as FieldSource) : ("unavailable" as FieldSource),
          originalValue: value,
          normalisedValue: value,
          retrievedAt: base.firstSeenAt,
          sourceReference: `profile:${base.id}`,
          verificationStatus: "unverified",
        };
      }
    }

    const schoolEcosystemEvidence: SchoolEcosystemEvidence[] = this.collectSchoolEcosystemEvidence(
      base,
    );

    return {
      id: base.id,
      workspaceId: base.workspaceId,
      identityKey: base.identityKey,
      identityKind: base.identityKind,
      canonicalProfileUrl: base.canonicalProfileUrl,
      displayName: base.displayName,
      headline: base.headline,
      currentRole: base.currentRole,
      organization: base.organization,
      location: base.location,
      providerProfileId: base.providerProfileId,
      professionalBackground: null,
      completeness,
      enrichmentStatus: result.enrichmentStatus,
      lastEnrichedAt:
        result.enrichmentStatus === "completed" ? nowIso() : base.lastSeenAt ?? null,
      fieldProvenance,
      schoolEcosystemEvidence,
      provenance: base.provenance,
      firstSeenAt: base.firstSeenAt,
      lastSeenAt: base.lastSeenAt,
    };
  }

  /**
   * Collect school-ecosystem evidence snippets from available profile fields.
   * Evidence is collected but never automatically classified.
   */
  private collectSchoolEcosystemEvidence(
    profile: CommenterProfile,
  ): SchoolEcosystemEvidence[] {
    const evidence: SchoolEcosystemEvidence[] = [];

    const textFields = [
      { field: "currentRole", value: profile.currentRole },
      { field: "organization", value: profile.organization },
      { field: "headline", value: profile.headline },
    ];

    for (const { field, value } of textFields) {
      if (!value) continue;
      const lower = value.toLowerCase();

      for (const [indicator, keywords] of Object.entries(SCHOOL_ECOSYSTEM_KEYWORDS)) {
        const matchedKeyword = keywords.find((k) => lower.includes(k.toLowerCase()));
        if (matchedKeyword) {
          evidence.push({
            indicator: indicator as SchoolEcosystemEvidence["indicator"],
            evidenceSnippet: value,
            sourceUrl: profile.canonicalProfileUrl ?? null,
            sourceReference: `profile:${profile.id}:field:${field}`,
          });
          break; // One indicator per field to avoid duplicates
        }
      }
    }

    return evidence;
  }

  private buildSkippedResult(
    profile: CommenterProfile,
    completeness: ProfileCompleteness,
  ): ProfileEnrichmentResult {
    return {
      commenterId: profile.id,
      identityKey: profile.identityKey,
      enrichmentStatus: "skipped",
      completeness,
      fieldsUpdated: [],
      fieldsSkipped: completeness.missingFields,
      schoolEcosystemEvidence: [],
      warnings: [],
      error: null,
    };
  }

  private buildNoProviderResult(profile: CommenterProfile): ProfileEnrichmentResult {
    const missing = this.identifyMissingFields(profile);
    const completeness = this.calculateCompleteness(profile, missing);
    return {
      commenterId: profile.id,
      identityKey: profile.identityKey,
      enrichmentStatus: "pending",
      completeness,
      fieldsUpdated: [],
      fieldsSkipped: missing,
      schoolEcosystemEvidence: [],
      warnings: ["No enrichment provider configured."],
      error: null,
    };
  }

  private buildAggregatedResult(
    runId: string,
    workspaceId: string,
    sourceId: string,
    status: EnrichmentStatus,
    startedAt: string,
    completedAt: string,
    totalProfiles: number,
    profilesEnriched: number,
    profilesSkipped: number,
    profilesFailed: number,
    fieldsUpdated: number,
    completenessAverage: number,
    providerLimitReached: boolean,
    perProfile: ProfileEnrichmentResult[],
    warnings: string[],
    error: { code: string; message: string } | null,
  ): AggregatedProfileEnrichmentResult {
    return {
      runId,
      workspaceId,
      sourceId,
      status,
      startedAt,
      completedAt,
      totalProfiles,
      profilesEnriched,
      profilesSkipped,
      profilesFailed,
      fieldsUpdated,
      completenessAverage,
      providerLimitReached,
      perProfile,
      warnings,
      error,
    };
  }
}
