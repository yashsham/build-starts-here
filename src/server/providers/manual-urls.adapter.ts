import type {
  ProviderCapabilities,
  ProviderCommenter,
  ProviderPage,
  ProviderPost,
  ProviderPostRef,
  ProviderRequestContext,
  PostQuery,
} from "../domain/interfaces/providers";
import { NormalisationService } from "../services/normalisation.service";

/**
 * Manual URL intake adapter.
 *
 * Accepts user-supplied LinkedIn post URLs, validates format, deduplicates,
 * and stores them as references. Does NOT scrape or retrieve post content
 * automatically. Posts are stored as URL references with pending extraction
 * status; commenter retrieval is not supported by this source.
 *
 * Compliance: pasting a URL does not imply access to private comments.
 * Only publicly visible post references are stored.
 */

const PROVIDER_ID = "linkedin-urls";

const CAPABILITIES: ProviderCapabilities = {
  postSearch: "unsupported",
  commentRetrieval: "unsupported",
  profileEnrichment: "unsupported",
  pagination: "none",
  completenessReporting: false,
  maxPageSize: null,
};

export class ManualUrlsAdapter {
  readonly id = PROVIDER_ID;
  readonly capabilities = CAPABILITIES;
  private readonly normalisation = new NormalisationService();

  /**
   * Validate and deduplicate a list of LinkedIn post URLs.
   * Returns valid unique URLs plus rejected entries with reasons.
   */
  validateAndDeduplicate(urls: readonly string[]): {
    valid: string[];
    rejected: Array<{ url: string; reason: string }>;
  } {
    const seen = new Set<string>();
    const valid: string[] = [];
    const rejected: Array<{ url: string; reason: string }> = [];

    for (const url of urls) {
      const normalised = this.normalisation.normaliseUrl(url);
      if (normalised.error || !normalised.isLinkedIn || !normalised.isPostUrl) {
        rejected.push({
          url,
          reason: normalised.error ?? "not a LinkedIn post URL",
        });
        continue;
      }
      if (seen.has(normalised.url!)) {
        rejected.push({ url, reason: "duplicate URL" });
        continue;
      }
      seen.add(normalised.url!);
      valid.push(normalised.url!);
    }

    return { valid, rejected };
  }

  /**
   * Convert validated URLs to ProviderPost shapes with pending extraction.
   * Matched phrase is empty for manual URLs (no phrase-based search).
   */
  toProviderPosts(urls: readonly string[]): ProviderPost[] {
    return urls.map((url) => ({
      providerPostId: null,
      url,
      authorName: null,
      authorProfileUrl: null,
      publishedAt: null,
      snippet: null,
    }));
  }

  /**
   * Manual URL source does not support phrase-based post search.
   * Returns empty results with a clear warning.
   */
  async searchPosts(
    _query: PostQuery,
    _context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderPost>> {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      retrievedCount: 0,
      totalAvailable: 0,
      completeness: "unknown",
      warnings: [
        "Manual URL source does not support phrase-based search. Use the manual URL intake endpoint to submit specific post URLs.",
      ],
    };
  }

  /**
   * Manual URL source does not support commenter retrieval.
   */
  async listCommenters(
    _post: ProviderPostRef,
    _context: ProviderRequestContext,
  ): Promise<ProviderPage<ProviderCommenter>> {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      retrievedCount: 0,
      totalAvailable: 0,
      completeness: "unknown",
      warnings: [
        "Commenter retrieval is not supported for manually supplied URLs. Post content and comments are not automatically retrieved.",
      ],
    };
  }

  /**
   * Verify the manual URL source. Always available (no external dependency).
   */
  async verify(): Promise<{ verified: boolean; message: string }> {
    return {
      verified: true,
      message: "Manual URL intake available. URLs are stored as references only.",
    };
  }
}
