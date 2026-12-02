/**
 * Profile Enrichment Engine — Prompt 08.
 *
 * Value objects for tracking profile enrichment progress, results,
 * field-level provenance, completeness, and school-ecosystem evidence.
 *
 * Enrichment is intentionally provider-agnostic: all provider-specific
 * operations live in provider adapters; this module only defines the
 * contracts and data shapes used by the enrichment service.
 *
 * Compliance: no unauthorised scraping, no fabricating professional
 * information, no inferring employment or school relationships without
 * evidence, never overwriting reliable data with weaker data.
 */

import type { SourceProvenance } from "./provenance";
import type { ProfileIdentityKind } from "./identity";

/** Enrichment lifecycle statuses. */
export type EnrichmentStatus =
  | "pending"
  | "running"
  | "completed"
  | "partial"
  | "failed"
  | "skipped";

/** Source of a field value, distinguishing verified from unverified. */
export type FieldSource =
  | "source_provided"
  | "provider_enriched"
  | "user_supplied"
  | "unavailable"
  | "unverified";

/** Verification status of a field value. */
export type FieldVerificationStatus = "verified" | "unverified" | "pending";

/**
 * Field-level provenance. Every enriched field retains where it came from,
 * the original value, the normalised value, when it was retrieved, and
 * whether it has been verified.
 */
export interface FieldProvenance {
  source: FieldSource;
  originalValue: unknown;
  normalisedValue: unknown;
  retrievedAt: string | null;
  sourceReference: string | null;
  verificationStatus: FieldVerificationStatus;
}

/**
 * Profile completeness assessment. A data-quality measure, not a relevance
 * score. Does not penalise a potentially relevant professional merely
 * because a field is unavailable.
 */
export interface ProfileCompleteness {
  percentage: number; // 0-100
  availableFields: string[];
  missingFields: string[];
  enrichmentStatus: EnrichmentStatus;
  dataFreshness: string | null;
}

/**
 * School-ecosystem evidence collected for the next AI-analysis stage.
 * Evidence is organised but never automatically classified based on
 * job-title keywords alone.
 */
export interface SchoolEcosystemEvidence {
  indicator:
    | "education_consultant"
    | "former_principal"
    | "school_director"
    | "school_owner"
    | "trustee"
    | "education_entrepreneur"
    | "school_network_professional"
    | "multi_school_experience"
    | "school_decision_maker_relationships";
  evidenceSnippet: string;
  sourceUrl: string | null;
  sourceReference: string;
}

/**
 * Enriched commenter profile result. Extends the source facts from
 * CommenterProfile with enrichment metadata, field-level provenance,
 * completeness, and school-ecosystem evidence.
 */
export interface EnrichedCommenterProfile {
  id: string;
  workspaceId: string;
  identityKey: string;
  identityKind: ProfileIdentityKind;
  canonicalProfileUrl: string | null;
  displayName: string | null;
  headline: string | null;
  currentRole: string | null;
  organization: string | null;
  location: string | null;
  providerProfileId: string | null;
  professionalBackground: string | null;
  completeness: ProfileCompleteness;
  enrichmentStatus: EnrichmentStatus;
  lastEnrichedAt: string | null;
  fieldProvenance: Record<string, FieldProvenance>;
  schoolEcosystemEvidence: SchoolEcosystemEvidence[];
  provenance: SourceProvenance;
  firstSeenAt: string;
  lastSeenAt: string;
}

/**
 * Result of enriching a single commenter profile.
 */
export interface ProfileEnrichmentResult {
  commenterId: string;
  identityKey: string;
  enrichmentStatus: EnrichmentStatus;
  completeness: ProfileCompleteness;
  fieldsUpdated: string[];
  fieldsSkipped: string[];
  schoolEcosystemEvidence: SchoolEcosystemEvidence[];
  warnings: string[];
  error: { code: string; message: string } | null;
}

/**
 * Aggregated result of enriching profiles across a discovery run.
 */
export interface AggregatedProfileEnrichmentResult {
  runId: string;
  workspaceId: string;
  sourceId: string;
  status: EnrichmentStatus;
  startedAt: string;
  completedAt: string;
  totalProfiles: number;
  profilesEnriched: number;
  profilesSkipped: number;
  profilesFailed: number;
  fieldsUpdated: number;
  completenessAverage: number;
  providerLimitReached: boolean;
  perProfile: ProfileEnrichmentResult[];
  warnings: string[];
  error: { code: string; message: string } | null;
}

/**
 * Capabilities declared by a profile enrichment provider.
 */
export interface EnrichmentProviderCapabilities {
  profileEnrichment: "supported" | "unsupported" | "unknown";
  /** Fields this provider can enrich. */
  supportedFields?: string[];
  /** Source ID for enrichment provider capabilities. */
  sourceId?: string;
  /** Whether the provider requires authentication. */
  authenticationRequired?: boolean;
  /** Maximum profiles per enrichment request. */
  maxProfilesPerRequest?: number | null;
}

/**
 * Input to a profile enrichment provider.
 */
export interface EnrichmentProviderInput {
  profileUrls: readonly string[];
  commenterIds: readonly string[];
  existingProfiles: ReadonlyArray<{
    commenterId: string;
    canonicalProfileUrl: string | null;
    displayName: string | null;
    currentRole: string | null;
    organization: string | null;
    location: string | null;
    headline: string | null;
    missingFields: string[];
  }>;
}

/**
 * Output from a profile enrichment provider.
 */
export interface EnrichmentProviderOutput {
  enrichedProfiles: Array<{
    commenterId: string;
    canonicalProfileUrl: string | null;
    displayName: string | null;
    headline: string | null;
    currentRole: string | null;
    organization: string | null;
    location: string | null;
    professionalBackground: string | null;
    fieldProvenance: Record<string, FieldProvenance>;
    schoolEcosystemEvidence: SchoolEcosystemEvidence[];
    sourceReference: string;
  }>;
  completeness: "complete" | "partial" | "unknown";
  warnings: string[];
}

/**
 * Provider-independent interface for profile enrichment.
 */
export interface IProfileEnrichmentProvider {
  readonly id: string;
  readonly capabilities: EnrichmentProviderCapabilities;
  enrich(
    input: EnrichmentProviderInput,
    context: { requestId: string; signal?: AbortSignal },
  ): Promise<EnrichmentProviderOutput>;
}
