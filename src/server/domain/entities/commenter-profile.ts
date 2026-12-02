import type { SourceProvenance } from "../value-objects/provenance";
import type { ProfileIdentityKind } from "../value-objects/identity";

/**
 * Workspace-scoped canonical profile. Professional facts only: AI judgements
 * belong to ProfileAnalysis and RelevanceScore, never to this entity.
 *
 * Deduplication rules:
 * - One profile row per (workspaceId, identityKey).
 * - Merging may fill missing fields but must not overwrite supplied facts with
 *   guesses.
 * - Merging must never delete or rewrite post-commenter relationships.
 */
export interface CommenterProfile {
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
  provenance: SourceProvenance;
  firstSeenAt: string;
  lastSeenAt: string;
}
