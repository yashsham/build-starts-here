import type { CommenterProfile } from "../domain/entities";
import type { SourceKind, SourceProvenance } from "../domain/value-objects/provenance";
import type { ProviderCommenter } from "../domain/interfaces/providers";
import { resolveProfileIdentity, type ProfileIdentity } from "../domain/value-objects/identity";
import { NormalisationService } from "../services/normalisation.service";

const SOURCE_KIND_BY_SOURCE_ID: Record<string, SourceKind> = {
  "demo-dataset": "demo",
  "uploaded-dataset": "upload",
  "linkedin-urls": "manual_urls",
  "licensed-provider": "licensed_provider",
};

/** Map a source id to its SourceKind, defaulting conservatively to "demo". */
export function sourceIdToKind(sourceId: string): SourceKind {
  return SOURCE_KIND_BY_SOURCE_ID[sourceId] ?? "demo";
}

/**
 * Resolve a provider commenter to a stable identity.
 *
 * Identity priority (matches the database schema and existing identity utility):
 *   1. Canonical LinkedIn profile URL (normalised — strongest browser-safe identity)
 *   2. Provider-specific stable profile ID
 *   3. Provisional name + organisation key (last resort; never triggers destructive merges)
 *
 * People are never merged on name alone. When no identifier is available,
 * null is returned and the caller records the case for review rather than
 * inventing an identifier.
 */
export interface ResolvedCommenterIdentity {
  identity: ProfileIdentity;
  profileUrl: string | null;
  providerProfileId: string | null;
  name: string | null;
  headline: string | null;
  currentRole: string | null;
  organization: string | null;
  location: string | null;
  commentId: string | null;
  commentedAt: string | null;
  excerpt: string | null;
}

export function resolveCommenterIdentity(
  commenter: ProviderCommenter,
): ResolvedCommenterIdentity | null {
  const identity = resolveProfileIdentity({
    profileUrl: commenter.profileUrl,
    providerProfileId: commenter.providerProfileId,
    name: commenter.name,
    organization: commenter.organization,
  });

  if (!identity) {
    return null;
  }

  return {
    identity,
    profileUrl: commenter.profileUrl,
    providerProfileId: commenter.providerProfileId,
    name: commenter.name,
    headline: commenter.headline,
    currentRole: commenter.currentRole,
    organization: commenter.organization,
    location: commenter.location,
    commentId: commenter.commentId,
    commentedAt: commenter.commentedAt,
    excerpt: commenter.excerpt,
  };
}

/**
 * Merge incoming facts into an existing profile without overwriting supplied
 * facts. Missing values stay missing; nothing is inferred.
 */
export function mergeProfileFacts(
  existing: CommenterProfile,
  incoming: {
    name?: string | null;
    headline?: string | null;
    currentRole?: string | null;
    organization?: string | null;
    location?: string | null;
    providerProfileId?: string | null;
    canonicalProfileUrl?: string | null;
  },
): CommenterProfile {
  return {
    ...existing,
    canonicalProfileUrl: existing.canonicalProfileUrl ?? incoming.canonicalProfileUrl ?? null,
    displayName: existing.displayName ?? incoming.name ?? null,
    headline: existing.headline ?? incoming.headline ?? null,
    currentRole: existing.currentRole ?? incoming.currentRole ?? null,
    organization: existing.organization ?? incoming.organization ?? null,
    location: existing.location ?? incoming.location ?? null,
    providerProfileId: existing.providerProfileId ?? incoming.providerProfileId ?? null,
  };
}

/**
 * Build a provenance block for an extracted commenter.
 */
export function buildCommenterProvenance({
  sourceId,
  providerId,
  retrievedAt,
  extractionMethod,
  evidenceRefs = [],
}: {
  sourceId: string;
  providerId: string | null;
  retrievedAt: string;
  extractionMethod: string;
  evidenceRefs?: string[];
}): SourceProvenance {
  return {
    sourceId,
    sourceKind: sourceIdToKind(sourceId),
    providerId,
    retrievedAt,
    extractionMethod,
    evidenceRefs,
  };
}

/**
 * Build a CommenterProfile from a resolved identity. The id is a placeholder
 * until the repository returns the persisted (possibly pre-existing) row.
 */
export function buildCommenterProfile({
  resolved,
  workspaceId,
  sourceId,
  providerId,
  nowIso,
}: {
  resolved: ResolvedCommenterIdentity;
  workspaceId: string;
  sourceId: string;
  providerId: string | null;
  nowIso: () => string;
}): CommenterProfile {
  const now = nowIso();
  return {
    id: crypto.randomUUID(),
    workspaceId,
    identityKey: resolved.identity.key,
    identityKind: resolved.identity.kind,
    canonicalProfileUrl: resolved.identity.canonicalUrl,
    displayName: resolved.name,
    headline: resolved.headline,
    currentRole: resolved.currentRole,
    organization: resolved.organization,
    location: resolved.location,
    providerProfileId: resolved.providerProfileId,
    provenance: buildCommenterProvenance({
      sourceId,
      providerId,
      retrievedAt: now,
      extractionMethod: "commenter-extraction",
      evidenceRefs: [resolved.commentId ? `comment:${resolved.commentId}` : "post-commenter"],
    }),
    firstSeenAt: now,
    lastSeenAt: now,
  };
}
