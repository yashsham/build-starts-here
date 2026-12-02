import type {
  ProviderCapabilities,
  ProviderCommenter,
  ProviderPage,
  ProviderPost,
  ProviderPostRef,
  ProviderRequestContext,
  PostQuery,
} from "../domain/interfaces/providers";
import type { LicensedProviderConfig } from "../config/env";

/**
 * Licensed data provider adapter.
 *
 * Only active when LICENSED_PROVIDER_ID, LICENSED_PROVIDER_BASE_URL, and
 * LICENSED_PROVIDER_API_KEY are all configured. Until a verification call
 * succeeds, the provider remains "configured_unverified" and no provider
 * requests are made.
 *
 * This is a contract skeleton. The actual API endpoints, request shapes,
 * and response parsing depend on the signed provider agreement and must be
 * implemented against the provider's documented API. No endpoints, SDK
 * methods, or capabilities are invented here.
 */

const PROVIDER_ID = "licensed-provider";

const UNSUPPORTED_CAPABILITIES: ProviderCapabilities = {
  postSearch: "unsupported",
  commentRetrieval: "unsupported",
  profileEnrichment: "unsupported",
  pagination: "none",
  completenessReporting: false,
  maxPageSize: null,
};

export class LicensedProviderAdapter {
  readonly id = PROVIDER_ID;
  private readonly config: LicensedProviderConfig | null;
  private verified = false;

  constructor(config: LicensedProviderConfig | null) {
    this.config = config;
    this.verified = false; // Stays unverified until a real verification call succeeds
  }

  get capabilities(): ProviderCapabilities {
    if (!this.config || !this.config.enabled || !this.verified) {
      return UNSUPPORTED_CAPABILITIES;
    }
    // Capabilities are unknown until the provider agreement and API are verified.
    return {
      postSearch: "unknown",
      commentRetrieval: "unknown",
      profileEnrichment: "unknown",
      pagination: "unknown",
      completenessReporting: false,
      maxPageSize: null,
    };
  }

  get isConfigured(): boolean {
    return Boolean(this.config && this.config.enabled);
  }

  get isVerified(): boolean {
    return this.verified;
  }

  /**
   * Verify the licensed provider. Must be implemented against the provider's
   * documented verification endpoint. Returns false until implemented.
   */
  async verify(): Promise<{ verified: boolean; message: string }> {
    if (!this.config) {
      return {
        verified: false,
        message:
          "Licensed provider not configured. Set LICENSED_PROVIDER_ID, LICENSED_PROVIDER_BASE_URL, and LICENSED_PROVIDER_API_KEY.",
      };
    }

    // No provider request is made here. Verification requires implementing
    // the provider's documented health/verify endpoint.
    this.verified = false;
    return {
      verified: false,
      message:
        "Licensed provider adapter not yet implemented against a documented API. No provider requests are made.",
    };
  }

  /**
   * Search posts via the licensed provider. Not implemented until verified.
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
      warnings: ["Licensed provider is not verified. No provider requests are made."],
    };
  }

  /**
   * List commenters via the licensed provider. Not implemented until verified.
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
      warnings: ["Licensed provider is not verified. No provider requests are made."],
    };
  }
}
