/**
 * SemanticDocumentBuilder — Prompt 10.
 *
 * Builds structured semantic documents from enriched commenter profiles
 * for embedding generation. Keeps source facts and AI interpretations
 * distinguishable, excludes unnecessary personal information from embedding
 * inputs, and does not add unsupported facts.
 */

import type { CommenterProfile } from "../domain/entities";
import type { SemanticDocument, SemanticField, SemanticMetadata } from "../domain/value-objects/semantic";
import { createHash } from "node:crypto";

const SEMANTIC_VERSION = "v1";

/**
 * Builds a semantic document from a commenter profile.
 *
 * Document sections (in order):
 *  1. Professional summary (from currentRole + organization)
 *  2. Current role
 *  3. Organisation
 *  4. Location
 *  5. Headline
 *  6. School ecosystem evidence (from enrichment)
 *
 * Only includes fields that have values. Missing values are omitted,
 * not invented.
 */
export class SemanticDocumentBuilder {
  private readonly version: string;

  constructor(version: string = SEMANTIC_VERSION) {
    this.version = version;
  }

  /**
   * Builds a semantic document from an enriched profile.
   */
  buildDocument(
    profile: CommenterProfile,
    provider: "nvidia" | "none",
    modelId: string,
    dimensions: number,
    schoolEcosystemEvidence: Array<{
      indicator: string;
      evidenceSnippet: string;
      sourceUrl: string | null;
      sourceReference: string;
    }> = [],
  ): SemanticDocument {
    const fields: SemanticField[] = [];

    // Professional summary: combines current role and organisation for context
    if (profile.currentRole || profile.organization) {
      const summaryParts: string[] = [];
      if (profile.currentRole) summaryParts.push(profile.currentRole);
      if (profile.organization) summaryParts.push(`at ${profile.organization}`);
      fields.push({
        name: "professional_summary",
        value: summaryParts.join(" "),
        source: "source_provided",
        sourceReference: `profile:${profile.id}`,
      });
    }

    // Current role
    if (profile.currentRole) {
      fields.push({
        name: "current_role",
        value: profile.currentRole,
        source: "source_provided",
        sourceReference: `profile:${profile.id}`,
      });
    }

    // Organisation
    if (profile.organization) {
      fields.push({
        name: "organisation",
        value: profile.organization,
        source: "source_provided",
        sourceReference: `profile:${profile.id}`,
      });
    }

    // Location
    if (profile.location) {
      fields.push({
        name: "location",
        value: profile.location,
        source: "source_provided",
        sourceReference: `profile:${profile.id}`,
      });
    }

    // Headline
    if (profile.headline) {
      fields.push({
        name: "headline",
        value: profile.headline,
        source: "source_provided",
        sourceReference: `profile:${profile.id}`,
      });
    }

    // School ecosystem evidence from enrichment
    for (const evidence of schoolEcosystemEvidence) {
      fields.push({
        name: `school_ecosystem_${evidence.indicator}`,
        value: evidence.evidenceSnippet,
        source: "provider_enriched",
        sourceReference: evidence.sourceReference,
      });
    }

    // Build content string: field name + value pairs, one per line
    const content = fields
      .map((f) => `${f.name}: ${f.value}`)
      .join("\n");

    const metadata: SemanticMetadata = {
      modelId,
      dimensions,
      provider,
      version: this.version,
      createdAt: new Date().toISOString(),
    };

    const inputHash = this.computeHash({
      commenterId: profile.id,
      fields: fields.map((f) => ({ name: f.name, value: f.value })),
      version: this.version,
    });

    return {
      commenterId: profile.id,
      content,
      fields,
      metadata,
      inputHash,
    };
  }

  /**
   * Computes a stable hash for the document content.
   * Used for caching embeddings.
   */
  private computeHash(payload: {
    commenterId: string;
    fields: Array<{ name: string; value: string }>;
    version: string;
  }): string {
    const canonical = JSON.stringify({
      commenterId: payload.commenterId,
      version: payload.version,
      fields: payload.fields.sort((a, b) => a.name.localeCompare(b.name)),
    });
    return createHash("sha256").update(canonical).digest("hex");
  }

  /** Get the current semantic document version. */
  getVersion(): string {
    return this.version;
  }
}
