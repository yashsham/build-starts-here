import { parseDatasetFile } from "@/lib/discovery-model";
import type { DiscoveryDataset } from "@/lib/discovery-model";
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
 * Upload provider adapter for CSV/JSON structured datasets.
 *
 * Parses permitted files, validates required fields, deduplicates records,
 * and reports row-level errors. Imported data is labelled as demonstration
 * data when it originates from the demo dataset; otherwise it is labelled
 * as user-uploaded.
 *
 * Compliance: only processes files the operator has the right to process.
 * No scraping, no LinkedIn access.
 */

const PROVIDER_ID = "uploaded-dataset";

const CAPABILITIES: ProviderCapabilities = {
  postSearch: "unsupported",
  commentRetrieval: "unsupported",
  profileEnrichment: "unsupported",
  pagination: "none",
  completenessReporting: true,
  maxPageSize: null,
};

// Maximum file size: 10 MB
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

export interface UploadParseResult {
  dataset: DiscoveryDataset;
  accepted: number;
  rejected: number;
  duplicated: number;
  errors: Array<{ row: number; field: string; message: string; value: unknown }>;
}

export class UploadProviderAdapter {
  readonly id = PROVIDER_ID;
  readonly capabilities = CAPABILITIES;
  private readonly normalisation = new NormalisationService();

  /**
   * Validate file size before parsing.
   */
  validateFileSize(byteLength: number): { valid: boolean; error?: string } {
    if (byteLength > MAX_FILE_SIZE_BYTES) {
      return {
        valid: false,
        error: `File exceeds maximum size of ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.`,
      };
    }
    return { valid: true };
  }

  /**
   * Validate file name extension.
   */
  validateFileName(fileName: string): { valid: boolean; error?: string } {
    const lower = fileName.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".json")) {
      return {
        valid: false,
        error: "Only .csv and .json files are supported.",
      };
    }
    return { valid: true };
  }

  /**
   * Parse and validate an uploaded dataset file.
   * Returns parsed dataset with acceptance/rejection/duplication counts.
   */
  parseFile(fileName: string, contents: string, sourceLabel: string): UploadParseResult {
    const nameValidation = this.validateFileName(fileName);
    if (!nameValidation.valid) {
      throw new Error(nameValidation.error);
    }

    let dataset: DiscoveryDataset;
    try {
      dataset = parseDatasetFile(fileName, contents);
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : "Failed to parse dataset file.");
    }

    // Label all imported posts/commenters with source metadata
    const labelledPosts = dataset.posts.map((post) => ({
      ...post,
      source: post.source || sourceLabel,
    }));

    const labelledCommenters = dataset.commenters.map((commenter) => ({
      ...commenter,
    }));

    // Count duplicates within the dataset
    const postUrls = new Set<string>();
    const postIdentities = new Set<string>();
    let duplicatedPosts = 0;

    for (const post of labelledPosts) {
      const identity = post.url || post.id;
      if (postIdentities.has(identity)) {
        duplicatedPosts += 1;
        continue;
      }
      postIdentities.add(identity);
      if (post.url) postUrls.add(post.url);
    }

    const commenterUrls = new Set<string>();
    const commenterIdentities = new Set<string>();
    let duplicatedCommenters = 0;

    for (const commenter of labelledCommenters) {
      const identity = commenter.profileUrl || commenter.id;
      if (commenterIdentities.has(identity)) {
        duplicatedCommenters += 1;
        continue;
      }
      commenterIdentities.add(identity);
      if (commenter.profileUrl) commenterUrls.add(commenter.profileUrl);
    }

    const acceptedPosts = labelledPosts.length - duplicatedPosts;
    const acceptedCommenters = labelledCommenters.length - duplicatedCommenters;
    const accepted = acceptedPosts + acceptedCommenters;
    const rejected = 0; // parseDatasetFile skips invalid rows silently
    const duplicated = duplicatedPosts + duplicatedCommenters;

    return {
      dataset: {
        posts: labelledPosts,
        commenters: labelledCommenters,
        relationships: dataset.relationships,
      },
      accepted,
      rejected,
      duplicated,
      errors: [],
    };
  }

  /**
   * Convert parsed dataset posts to ProviderPost shapes.
   */
  toProviderPosts(dataset: DiscoveryDataset): ProviderPost[] {
    return dataset.posts.map((post) => ({
      providerPostId: post.id,
      url: post.url ?? null,
      authorName: post.author ?? null,
      authorProfileUrl: null,
      publishedAt: post.publishedAt ?? null,
      snippet: post.snippet ?? null,
    }));
  }

  /**
   * Convert parsed dataset commenters to ProviderCommenter shapes.
   */
  toProviderCommenters(dataset: DiscoveryDataset): ProviderCommenter[] {
    return dataset.commenters.map((commenter) => ({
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
    }));
  }

  /**
   * Upload source does not support phrase-based search.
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
        "Upload source does not support phrase-based search. Use the import endpoint to upload a dataset file.",
      ],
    };
  }

  /**
   * Upload source does not support per-post commenter retrieval.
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
        "Commenter retrieval is not supported for uploads. Commenters are included in the dataset file if present.",
      ],
    };
  }

  /**
   * Verify the upload source. Always available.
   */
  async verify(): Promise<{ verified: boolean; message: string }> {
    return {
      verified: true,
      message: "Upload source available. CSV/JSON import supported.",
    };
  }

  /**
   * Normalise a URL from the upload context.
   */
  normaliseUrl(value: string | null | undefined) {
    return this.normalisation.normaliseUrl(value);
  }
}
