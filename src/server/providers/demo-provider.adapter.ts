import type {
  ProviderCapabilities,
  ProviderCommenter,
  ProviderPage,
  ProviderPost,
  ProviderPostRef,
  ProviderRequestContext,
  PostQuery,
} from "../domain/interfaces/providers";
import type {
  EnrichmentProviderInput,
  EnrichmentProviderOutput,
  FieldProvenance,
  FieldSource,
  FieldVerificationStatus,
  IProfileEnrichmentProvider,
  SchoolEcosystemEvidence,
} from "../domain/value-objects/enrichment";
import { buildCommenterProvenance, sourceIdToKind } from "../utils/commenter-identity";

/**
 * Deterministic demonstration provider.
 *
 * Every record is visibly labelled [DEMO DATA]. This provider never makes
 * external requests, never scrapes, and never presents sample data as live
 * LinkedIn data. It is used for development, evaluation, and as a fallback
 * when no authorised provider is configured.
 *
 * Implements PostSearchProvider and CommenterSourceProvider against the
 * bundled DEMO_DATASET.
 */

import { DEMO_DATASET } from "@/lib/demo-dataset";
import type { DiscoveryDataset } from "@/lib/discovery-model";

const PROVIDER_ID = "demo-dataset";

const CAPABILITIES: ProviderCapabilities = {
  postSearch: "supported",
  commentRetrieval: "supported",
  profileEnrichment: "supported",
  pagination: "offset",
  completenessReporting: true,
  maxPageSize: 100,
  supportedFields: [
    "currentRole",
    "organization",
    "location",
    "headline",
    "professionalBackground",
  ],
  authenticationRequired: false,
};

function toProviderPost(post: DiscoveryDataset["posts"][number]): ProviderPost {
  return {
    providerPostId: post.id,
    url: post.url ?? null,
    authorName: post.author ?? null,
    authorProfileUrl: null,
    publishedAt: post.publishedAt ?? null,
    snippet: post.snippet ?? null,
  };
}

function toProviderCommenter(commenter: DiscoveryDataset["commenters"][number]): ProviderCommenter {
  return {
    providerProfileId: commenter.id,
    profileUrl: commenter.profileUrl ?? null,
    name: commenter.name ?? null,
    headline: null,
    currentRole: commenter.currentRole ?? null,
    organization: commenter.organization ?? null,
    location: commenter.location ?? null,
    commentId: null,
    commentedAt: null,
    excerpt: null,
  };
}

function matchPhrase(posts: DiscoveryDataset["posts"], phrase: string): DiscoveryDataset["posts"] {
  const lower = phrase.toLowerCase().trim();
  if (!lower) return posts;
  return posts.filter(
    (post) =>
      (post.snippet ?? "").toLowerCase().includes(lower) ||
      (post.author ?? "").toLowerCase().includes(lower) ||
      (post.phrase ?? "").toLowerCase().includes(lower),
  );
}

function paginate<T>(
  items: readonly T[],
  limit: number,
  offset: number,
): { items: T[]; nextCursor: string | null; hasMore: boolean } {
  const start = offset;
  const end = Math.min(offset + limit, items.length);
  const pageItems = items.slice(start, end);
  return {
    items: pageItems,
    nextCursor: end < items.length ? String(end) : null,
    hasMore: end < items.length,
  };
}

export class DemoProviderAdapter {
  readonly id = PROVIDER_ID;
  readonly capabilities = CAPABILITIES;

  private readonly dataset: DiscoveryDataset;

  constructor() {
    this.dataset = DEMO_DATASET;
  }

  async searchPosts(
    query: PostQuery,
    context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderPost>> {
    // context.signal is respected by callers; this provider performs no I/O.
    void context;

    const matched = matchPhrase(this.dataset.posts, query.phrase);
    const limit = Math.min(query.limit, 5); // Prompt 05: up to five qualifying posts
    const offset = 0; // Demo provider is deterministic; offset-based paging available

    const { items, nextCursor, hasMore } = paginate(matched, limit, offset);

    return {
      items: items.map(toProviderPost),
      nextCursor,
      hasMore,
      retrievedCount: items.length,
      totalAvailable: matched.length,
      completeness: items.length >= matched.length ? "complete" : "partial",
      warnings: [
        "[DEMO DATA] All records are fictitious demonstration data. Never present as live LinkedIn results.",
      ],
    };
  }

  async listCommenters(
    post: ProviderPostRef,
    context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderCommenter>> {
    void context;

    const postCommenters = this.dataset.commenters.filter((c) =>
      this.dataset.relationships.some(
        (r) => r.postId === post.providerPostId && r.commenterId === c.id,
      ),
    );

    const { items, nextCursor, hasMore } = paginate(postCommenters, 50, 0);

    return {
      items: items.map(toProviderCommenter),
      nextCursor,
      hasMore,
      retrievedCount: items.length,
      totalAvailable: postCommenters.length,
      completeness: items.length >= postCommenters.length ? "complete" : "partial",
      warnings: ["[DEMO DATA] All commenter records are fictitious demonstration data."],
    };
  }

  /**
   * Return the full demo dataset for import/preview purposes.
   * Clearly labelled as demonstration data.
   */
  getDataset(): DiscoveryDataset {
    return this.dataset;
  }

  /**
   * Verify that the demo provider is available. Always true (no external dependency).
   */
  async verify(): Promise<{ verified: boolean; message: string }> {
    return {
      verified: true,
      message: "Demo provider available. All records are labelled [DEMO DATA].",
    };
  }

  /**
   * Enrich profiles using the demo dataset.
   * All returned data is visibly labelled [DEMO DATA].
   */
  async enrich(
    input: EnrichmentProviderInput,
    context: { requestId: string; signal?: AbortSignal },
  ): Promise<EnrichmentProviderOutput> {
    void context;

    const enrichedProfiles: EnrichmentProviderOutput["enrichedProfiles"] = [];

    for (let i = 0; i < input.profileUrls.length; i += 1) {
      const profileUrl = input.profileUrls[i] ?? null;
      const commenterId = input.commenterIds[i] ?? `unknown-${i}`;

      // Look up the commenter in the demo dataset by profile URL.
      const datasetCommenter = this.dataset.commenters.find(
        (c) => c.profileUrl === profileUrl,
      );

      if (!datasetCommenter) {
        // No match in demo dataset - return minimal enrichment.
        enrichedProfiles.push({
          commenterId,
          canonicalProfileUrl: profileUrl,
          displayName: null,
          headline: null,
          currentRole: null,
          organization: null,
          location: null,
          professionalBackground: null,
          fieldProvenance: {
            canonicalProfileUrl: {
              source: "source_provided" as FieldSource,
              originalValue: profileUrl,
              normalisedValue: profileUrl,
              retrievedAt: new Date().toISOString(),
              sourceReference: `demo-dataset:profile:${commenterId}`,
              verificationStatus: "unverified" as FieldVerificationStatus,
            },
          },
          schoolEcosystemEvidence: [],
          sourceReference: `demo-dataset:profile:${commenterId}`,
        });
        continue;
      }

      const now = new Date().toISOString();
      const provenance = buildCommenterProvenance({
        sourceId: "demo-dataset",
        providerId: null,
        retrievedAt: now,
        extractionMethod: "demo-enrichment",
        evidenceRefs: [`commenter:${datasetCommenter.id}`],
      });

      // Collect school-ecosystem evidence from available fields.
      const schoolEcosystemEvidence: SchoolEcosystemEvidence[] = [];
      const textFields = [
        { field: "currentRole", value: datasetCommenter.currentRole ?? null },
        { field: "organization", value: datasetCommenter.organization ?? null },
      ];
      for (const { field, value } of textFields) {
        if (!value) continue;
        const lower = value.toLowerCase();
        const indicator = this.matchSchoolEcosystemIndicator(lower);
        if (indicator) {
          schoolEcosystemEvidence.push({
            indicator,
            evidenceSnippet: value,
            sourceUrl: datasetCommenter.profileUrl ?? null,
            sourceReference: `demo-dataset:commenter:${datasetCommenter.id}:field:${field}`,
          });
        }
      }

      const fieldProvenance: Record<string, FieldProvenance> = {};
      const fields: Array<[string, string | null]> = [
        ["displayName", datasetCommenter.name ?? null],
        ["headline", null],
        ["currentRole", datasetCommenter.currentRole ?? null],
        ["organization", datasetCommenter.organization ?? null],
        ["location", datasetCommenter.location ?? null],
        ["professionalBackground", null],
      ];
      for (const [fieldName, value] of fields) {
        fieldProvenance[fieldName] = {
          source: value ? ("source_provided" as FieldSource) : ("unavailable" as FieldSource),
          originalValue: value,
          normalisedValue: value,
          retrievedAt: now,
          sourceReference: `demo-dataset:commenter:${datasetCommenter.id}`,
          verificationStatus: "unverified" as FieldVerificationStatus,
        };
      }

      enrichedProfiles.push({
        commenterId,
        canonicalProfileUrl: datasetCommenter.profileUrl ?? null,
        displayName: datasetCommenter.name ?? null,
        headline: null,
        currentRole: datasetCommenter.currentRole ?? null,
        organization: datasetCommenter.organization ?? null,
        location: datasetCommenter.location ?? null,
        professionalBackground: null,
        fieldProvenance,
        schoolEcosystemEvidence,
        sourceReference: `demo-dataset:commenter:${datasetCommenter.id}`,
      });
    }

    return {
      enrichedProfiles,
      completeness: "complete",
      warnings: [
        "[DEMO DATA] All enrichment records are fictitious demonstration data. Never present as live LinkedIn results.",
      ],
    };
  }

  /**
   * Match a school ecosystem indicator from lowercase text.
   * Evidence collection only - never used for automatic classification.
   */
  private matchSchoolEcosystemIndicator(lower: string): SchoolEcosystemEvidence["indicator"] | null {
    const indicatorKeywords: Record<SchoolEcosystemEvidence["indicator"], string[]> = {
      education_consultant: ["consultant", "advisor"],
      former_principal: ["former principal", "ex-principal"],
      school_director: ["school director"],
      school_owner: ["school owner"],
      trustee: ["trustee"],
      education_entrepreneur: ["entrepreneur", "founder"],
      school_network_professional: ["academy trust", "school network"],
      multi_school_experience: ["multiple schools", "several schools"],
      school_decision_maker_relationships: ["school decision maker", "headteacher"],
    };

    for (const [indicator, keywords] of Object.entries(indicatorKeywords)) {
      if (keywords.some((k) => lower.includes(k))) {
        return indicator as SchoolEcosystemEvidence["indicator"];
      }
    }
    return null;
  }
}
