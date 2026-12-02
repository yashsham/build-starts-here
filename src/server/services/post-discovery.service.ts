/**
 * Post Discovery Engine - Prompt 06.
 *
 * Implements the full post discovery pipeline:
 *  1. Validate and normalise the search phrase
 *  2. Load the selected data source and verify its capabilities
 *  3. Check whether phrase-based post discovery is supported
 *  4. Submit the query using the provider's documented interface
 *  5. Retrieve available results with pagination
 *  6. Normalise post metadata
 *  7. Validate URLs, dates, authors, and snippets
 *  8. Remove duplicate posts
 *  9. Evaluate topical relevance (two-stage: candidate retrieval + relevance validation)
 * 10. Select the five most recent qualifying posts
 * 11. Persist results and run-post associations
 * 12. Return structured results and discovery status
 *
 * Provider-specific search logic stays inside provider adapters. This service
 * only orchestrates and applies relevance validation/selection.
 *
 * Compliance: only uses authorised configured sources. No scraping,
 * no unauthorized LinkedIn access. Never fabricates posts or metadata.
 */

import type { AppConfig } from "../config/env";
import type { DiscoveryRun, DiscoveryRunStatus, DiscoveredPost } from "../domain/entities";
import type {
  ExtractionStatus,
  SourceKind,
  SourceProvenance,
} from "../domain/value-objects/provenance";
import type {
  RelevanceStatus,
  RelevanceValidation,
  RelevanceValidationInput,
  PostMetadataValidation,
  ValidatedPostCandidate,
  FivePostSelection,
} from "../domain/value-objects/relevance";
import type {
  DiscoveryRunRepository,
  DiscoveredPostRepository,
} from "../domain/interfaces/repositories";
import type {
  PostSearchProvider,
  ProviderPage,
  ProviderPost,
  ProviderRequestContext,
} from "../domain/interfaces/providers";
import type { SupabaseGateway } from "../domain/interfaces/services";
import { ConfigurationError, DependencyError, ValidationError } from "../utils/errors";
import { withTimeout } from "../utils/retry";
import { NormalisationService } from "./normalisation.service";
import { SystemClock } from "./../utils/clock";

const MAX_POSTS_PER_RUN = 5;
const PROVIDER_TIMEOUT_MS = 10000;
const MAX_SEARCH_PAGES = 3;

const DEMO_SOURCE_ID = "demo-dataset";
const MANUAL_URLS_SOURCE_ID = "linkedin-urls";
const LICENSED_SOURCE_ID = "licensed-provider";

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

function extractStatusFromCompleteness(
  completeness: "complete" | "partial" | "unknown",
): ExtractionStatus {
  switch (completeness) {
    case "complete":
      return "complete";
    case "partial":
      return "partial";
    default:
      return "pending";
  }
}

/**
 * Relevance validation engine (Stage B of the two-stage approach).
 *
 * Default method is "keyword" (cheap, deterministic). "semantic" or "llm"
 * methods are only used when explicitly configured, avoiding unnecessary
 * model calls for every result.
 */
class RelevanceValidator {
  private readonly normalisation: NormalisationService;
  private readonly method: RelevanceValidation["method"];
  private readonly llmEnabled: boolean;

  constructor(
    normalisation: NormalisationService,
    options: {
      method?: RelevanceValidation["method"];
      llmEnabled?: boolean;
    } = {},
  ) {
    this.normalisation = normalisation;
    this.method = options.method ?? "keyword";
    this.llmEnabled = options.llmEnabled ?? false;
  }

  /**
   * Validate whether a post is topically relevant to the search phrase.
   * Returns a RelevanceValidation with status, confidence, evidence, and rationale.
   */
  validate(input: RelevanceValidationInput): RelevanceValidation {
    const phraseTokens =
      this.normalisation.normaliseName(input.phrase)?.toLowerCase().split(/\s+/).filter(Boolean) ??
      [];

    const snippet = input.snippet ?? "";
    const author = input.authorName ?? "";
    const combinedText = `${snippet} ${author}`.toLowerCase();

    // Stage B: Relevance validation
    if (this.method === "llm" && this.llmEnabled) {
      return this.validateWithLLM(input);
    }

    if (this.method === "semantic") {
      return this.validateWithSemantic(input);
    }

    // Default: keyword-based validation (cheap, deterministic)
    return this.validateWithKeyword(input, phraseTokens, combinedText);
  }

  private validateWithKeyword(
    input: RelevanceValidationInput,
    phraseTokens: string[],
    combinedText: string,
  ): RelevanceValidation {
    const evidence: string[] = [];

    // Check for exact phrase match
    const phraseLower = input.phrase.toLowerCase().trim();
    if (phraseLower && combinedText.includes(phraseLower)) {
      evidence.push(`Exact phrase match: "${input.phrase}"`);
    }

    // Check for individual token matches
    const matchedTokens = phraseTokens.filter((t) => combinedText.includes(t));
    const matchRatio = phraseTokens.length > 0 ? matchedTokens.length / phraseTokens.length : 0;

    if (matchedTokens.length > 0) {
      evidence.push(`Keyword match: ${matchedTokens.length}/${phraseTokens.length} tokens`);
    }

    // Determine status
    let status: RelevanceStatus;
    let confidence: RelevanceValidation["confidence"];
    let rationale: string;

    if (phraseLower && combinedText.includes(phraseLower)) {
      status = "directly_relevant";
      confidence = "high";
      rationale = "Post contains the exact search phrase.";
    } else if (matchRatio >= 0.5 && matchedTokens.length > 0) {
      status = "contextually_relevant";
      confidence = "medium";
      rationale = "Post contains multiple search phrase tokens but not the exact phrase.";
    } else if (matchedTokens.length > 0) {
      status = "contextually_relevant";
      confidence = "low";
      rationale = "Post contains some search phrase tokens but weak relevance.";
    } else {
      status = "irrelevant";
      confidence = null;
      rationale = "Post does not contain any search phrase tokens.";
    }

    if (evidence.length === 0) {
      evidence.push("No keyword matches found in post content or author.");
    }

    return { status, confidence, evidence, method: "keyword", rationale };
  }

  private validateWithSemantic(input: RelevanceValidationInput): RelevanceValidation {
    // Semantic validation would use embeddings. Without a configured
    // embedding provider, fall back to keyword validation.
    return this.validateWithKeyword(
      input,
      input.phrase.toLowerCase().trim().split(/\s+/).filter(Boolean),
      `${input.snippet ?? ""} ${input.authorName ?? ""}`.toLowerCase(),
    );
  }

  private validateWithLLM(input: RelevanceValidationInput): RelevanceValidation {
    // LLM validation would use a configured LLM provider. Without one,
    // fall back to keyword validation to avoid unnecessary model calls.
    return this.validateWithKeyword(
      input,
      input.phrase.toLowerCase().trim().split(/\s+/).filter(Boolean),
      `${input.snippet ?? ""} ${input.authorName ?? ""}`.toLowerCase(),
    );
  }
}

/**
 * PostDiscoveryService: orchestrates the post discovery pipeline with
 * relevance validation and five-post selection.
 *
 * Extends the acquisition layer by adding:
 * - Search phrase validation and normalisation
 * - Provider capability verification before search
 * - Relevance validation (Stage B of two-stage approach)
 * - Five-post selection with newest-first ordering
 * - Post metadata validation with warnings
 */
export class PostDiscoveryService {
  private readonly config: AppConfig;
  private readonly supabase: SupabaseGateway;
  private readonly normalisation: NormalisationService;
  private readonly clock: SystemClock;
  private readonly discoveryRunRepository: DiscoveryRunRepository;
  private readonly discoveredPostRepository: DiscoveredPostRepository;

  private readonly providers: Map<string, PostSearchProvider>;
  private readonly relevanceValidator: RelevanceValidator;

  constructor(
    config: AppConfig,
    supabase: SupabaseGateway,
    repositories: {
      discoveryRuns: DiscoveryRunRepository;
      discoveredPosts: DiscoveredPostRepository;
    },
    normalisation: NormalisationService,
    providers: Iterable<PostSearchProvider> = [],
    relevanceOptions?: {
      method?: RelevanceValidation["method"];
      llmEnabled?: boolean;
    },
  ) {
    this.config = config;
    this.supabase = supabase;
    this.normalisation = normalisation;
    this.clock = new SystemClock();
    this.discoveryRunRepository = repositories.discoveryRuns;
    this.discoveredPostRepository = repositories.discoveredPosts;
    this.relevanceValidator = new RelevanceValidator(normalisation, relevanceOptions);

    this.providers = new Map();
    for (const provider of providers) {
      this.providers.set(provider.id, provider);
    }
  }

  /**
   * Register a post search provider.
   */
  registerProvider(provider: PostSearchProvider): void {
    this.providers.set(provider.id, provider);
  }

  /**
   * Get a registered provider by ID.
   */
  getProvider(id: string): PostSearchProvider | undefined {
    return this.providers.get(id);
  }

  /**
   * Validate and normalise a search phrase.
   * Returns the normalised phrase and any warnings.
   */
  validatePhrase(phrase: string): { phrase: string; warnings: string[] } {
    const warnings: string[] = [];

    if (!phrase || typeof phrase !== "string") {
      throw new ValidationError("Search phrase is required.", [
        { path: "phrase", message: "Phrase must be a non-empty string." },
      ]);
    }

    const trimmed = phrase.trim();
    if (!trimmed) {
      throw new ValidationError("Search phrase is required.", [
        { path: "phrase", message: "Phrase must not be empty or whitespace only." },
      ]);
    }

    if (trimmed.length < 2) {
      warnings.push("Phrase is shorter than 2 characters; results may be imprecise.");
    }

    if (trimmed.length > 120) {
      throw new ValidationError("Search phrase too long.", [
        { path: "phrase", message: "Phrase must not exceed 120 characters." },
      ]);
    }

    return { phrase: trimmed, warnings };
  }

  /**
   * Load a data source configuration and verify its capabilities support
   * phrase-based post discovery.
   */
  getSourceConfig(kind: "demo" | "upload" | "manual_urls" | "licensed_provider"): {
    kind: string;
    sourceId: string;
    providerId: string | null;
    enabled: boolean;
    supportsPostSearch: boolean;
  } | null {
    const sourceIdMap: Record<string, string> = {
      demo: DEMO_SOURCE_ID,
      upload: "uploaded-dataset",
      manual_urls: MANUAL_URLS_SOURCE_ID,
      licensed_provider: LICENSED_SOURCE_ID,
    };

    const sourceId = sourceIdMap[kind];
    if (!sourceId) return null;

    const provider = this.providers.get(sourceId);
    const supportsPostSearch = Boolean(
      provider && provider.capabilities.postSearch === "supported",
    );

    return {
      kind,
      sourceId,
      providerId:
        kind === "licensed_provider" ? (this.config.providers.licensed?.providerId ?? null) : null,
      enabled: kind !== "licensed_provider" || Boolean(this.config.providers.licensed),
      supportsPostSearch,
    };
  }

  /**
   * Execute a post discovery run end-to-end with relevance validation.
   *
   * Steps:
   *  1. Validate and normalise the search phrase
   *  2. Load the selected data source and verify capabilities
   *  3. Check whether phrase-based post discovery is supported
   *  4. Submit the query using the provider's documented interface
   *  5. Retrieve available results with pagination
   *  6. Normalise post metadata
   *  7. Validate URLs, dates, authors, and snippets
   *  8. Remove duplicate posts
   *  9. Evaluate topical relevance (Stage B)
   * 10. Select the five most recent qualifying posts
   *  11. Persist results and run-post associations
   *  12. Return structured results and discovery status
   */
  async executePostDiscovery(
    workspaceId: string,
    sourceKind: "demo" | "upload" | "manual_urls" | "licensed_provider",
    phrase: string,
    requestedPostLimit = MAX_POSTS_PER_RUN,
    idempotencyKey?: string,
    userId?: string,
  ): Promise<{
    runId: string;
    phrase: string;
    sourceId: string;
    selection: FivePostSelection;
    persisted: {
      postsInserted: number;
      postsSkipped: number;
    };
    warnings: string[];
  }> {
    // Step 1: Validate and normalise the search phrase
    const { phrase: normalisedPhrase, warnings: phraseWarnings } = this.validatePhrase(phrase);

    // Step 2-3: Load source config and verify post search support
    const sourceConfig = this.getSourceConfig(sourceKind);
    if (!sourceConfig) {
      throw new ValidationError(`Unknown source kind: ${sourceKind}`, [
        { path: "source", message: `Source "${sourceKind}" is not supported.` },
      ]);
    }

    if (!sourceConfig.enabled) {
      throw new ConfigurationError(
        `Source "${sourceKind}" is not enabled. Configure required credentials.`,
      );
    }

    if (!sourceConfig.supportsPostSearch) {
      return {
        runId: crypto.randomUUID(),
        phrase: normalisedPhrase,
        sourceId: sourceConfig.sourceId,
        selection: {
          posts: [],
          targetCount: MAX_POSTS_PER_RUN,
          actualCount: 0,
          completionStatus: "failed",
          reason: `Source "${sourceKind}" does not support phrase-based post discovery.`,
          warnings: [...phraseWarnings],
        },
        persisted: { postsInserted: 0, postsSkipped: 0 },
        warnings: [...phraseWarnings],
      };
    }

    const runId = crypto.randomUUID();
    const startedAt = nowIso();

    // Step 1 (continued): Create the discovery run
    const run: DiscoveryRun = {
      id: runId,
      workspaceId,
      userId: userId ?? null,
      phrase: normalisedPhrase,
      sourceId: sourceConfig.sourceId,
      status: "running",
      requestedPostLimit: Math.min(requestedPostLimit, MAX_POSTS_PER_RUN),
      counts: { posts: 0, commenters: 0, relationships: 0 },
      error: null,
      createdAt: startedAt,
      startedAt,
      completedAt: null,
    };

    try {
      await this.discoveryRunRepository.create(run);
    } catch (error) {
      throw new DependencyError("Failed to create discovery run.", { cause: error });
    }

    const warnings: string[] = [...phraseWarnings];

    try {
      // Step 4-5: Submit query and retrieve results with pagination
      const provider = this.providers.get(sourceConfig.sourceId);
      if (!provider) {
        throw new ConfigurationError(`Provider "${sourceConfig.sourceId}" is not registered.`);
      }

      const allProviderPosts: ProviderPost[] = [];
      let nextCursor: string | null = null;
      let pagesProcessed = 0;
      let providerCompleteness: "complete" | "partial" | "unknown" = "unknown";
      const providerWarnings: string[] = [];

      do {
        const page = await withTimeout(
          (signal) =>
            provider.searchPosts(
              {
                phrase: normalisedPhrase,
                limit: Math.min(requestedPostLimit, MAX_POSTS_PER_RUN),
                since: null,
                locale: null,
              },
              { requestId: runId, signal },
            ),
          PROVIDER_TIMEOUT_MS,
          `Post search timed out for source "${sourceConfig.sourceId}"`,
        );

        allProviderPosts.push(...page.items);
        nextCursor = page.nextCursor;
        pagesProcessed += 1;
        providerCompleteness = page.completeness;
        providerWarnings.push(...page.warnings);

        // Respect provider pagination limits
        if (!page.hasMore || !nextCursor || pagesProcessed >= MAX_SEARCH_PAGES) {
          break;
        }
      } while (nextCursor);

      warnings.push(...providerWarnings);

      // Step 6-7: Normalise post metadata and validate
      const validatedCandidates: ValidatedPostCandidate[] = [];
      const seenUrls = new Set<string>();
      const seenProviderIds = new Set<string>();

      for (const item of allProviderPosts) {
        const urlResult = this.normalisation.normaliseUrl(item.url);
        const publishedAt = this.normalisation.normaliseTimestamp(item.publishedAt);
        const authorName = this.normalisation.normaliseName(item.authorName);
        const snippet = this.normalisation.normaliseName(item.snippet);

        // Build metadata validation
        const metadataValidation: PostMetadataValidation = {
          urlValid: Boolean(urlResult.url && !urlResult.error),
          urlNormalised: urlResult.url,
          authorPresent: Boolean(authorName),
          dateValid: Boolean(publishedAt),
          dateNormalised: publishedAt,
          snippetPresent: Boolean(snippet),
          sourceReferencePresent: Boolean(item.providerPostId || item.url),
          warnings: [],
        };

        if (urlResult.error) {
          metadataValidation.warnings.push(`URL validation: ${urlResult.error}`);
        }
        if (!publishedAt && item.publishedAt) {
          metadataValidation.warnings.push("Publication date could not be parsed.");
        }
        if (!authorName && item.authorName) {
          metadataValidation.warnings.push("Author name is missing.");
        }
        if (!snippet && item.snippet) {
          metadataValidation.warnings.push("Content snippet is missing.");
        }

        // Step 8: Remove duplicate posts (by URL or provider ID)
        const urlKey = urlResult.url;
        const providerIdKey = item.providerPostId;

        if (urlKey && seenUrls.has(urlKey)) {
          continue; // Duplicate URL
        }
        if (providerIdKey && seenProviderIds.has(providerIdKey)) {
          continue; // Duplicate provider ID
        }

        if (urlKey) seenUrls.add(urlKey);
        if (providerIdKey) seenProviderIds.add(providerIdKey);

        // Step 9: Evaluate topical relevance (Stage B)
        const relevanceValidation = this.relevanceValidator.validate({
          phrase: normalisedPhrase,
          postUrl: item.url,
          authorName: item.authorName,
          snippet: item.snippet,
          publishedAt: item.publishedAt,
          providerPostId: item.providerPostId,
        });

        validatedCandidates.push({
          post: {
            providerPostId: item.providerPostId,
            url: item.url,
            authorName: item.authorName,
            authorProfileUrl: item.authorProfileUrl,
            publishedAt: item.publishedAt,
            snippet: item.snippet,
            matchedPhrase: normalisedPhrase,
          },
          metadataValidation,
          relevanceValidation,
          extractionStatus: extractStatusFromCompleteness(providerCompleteness),
          sourceReference: {
            provider: sourceConfig.sourceId,
            itemId: item.providerPostId,
            url: item.url,
            pagesProcessed,
          },
        });
      }

      // Step 10: Select the five most recent qualifying posts
      const selection = this.selectTopFive(validatedCandidates, requestedPostLimit);

      warnings.push(...selection.warnings);

      // Step 11: Persist results
      const postsToPersist: DiscoveredPost[] = selection.posts.map((candidate) => ({
        id: crypto.randomUUID(),
        runId,
        sourceId: sourceConfig.sourceId,
        providerPostId: candidate.post.providerPostId,
        canonicalUrl: candidate.post.url,
        authorName: candidate.post.authorName,
        authorProfileUrl: candidate.post.authorProfileUrl,
        publishedAt: candidate.post.publishedAt,
        snippet: candidate.post.snippet,
        matchedPhrase: candidate.post.matchedPhrase,
        extractionStatus: candidate.extractionStatus,
        provenance: buildProvenance(
          sourceConfig.sourceId,
          sourceKind,
          sourceConfig.providerId,
          "post-discovery",
          [`run:${runId}`, `relevance:${candidate.relevanceValidation.status}`],
        ),
        createdAt: nowIso(),
      }));

      await this.discoveredPostRepository.upsertMany(postsToPersist);

      // Step 12: Update run status and counts
      const completedAt = nowIso();
      const finalStatus: DiscoveryRunStatus =
        selection.completionStatus === "complete"
          ? "completed"
          : selection.completionStatus === "partial"
            ? "partial"
            : "failed";

      await this.discoveryRunRepository.save({
        ...run,
        status: finalStatus,
        counts: {
          posts: postsToPersist.length,
          commenters: 0,
          relationships: 0,
        },
        completedAt,
      });

      return {
        runId,
        phrase: normalisedPhrase,
        sourceId: sourceConfig.sourceId,
        selection,
        persisted: {
          postsInserted: postsToPersist.length,
          postsSkipped: 0,
        },
        warnings,
      };
    } catch (error) {
      // Record failed run with error summary; never silently discard
      const completedAt = nowIso();
      await this.discoveryRunRepository.save({
        ...run,
        status: "failed",
        completedAt,
        error: {
          code: error instanceof Error ? error.constructor.name : "UnknownError",
          message: error instanceof Error ? error.message : "Post discovery failed.",
        },
      });
      throw error;
    }
  }

  /**
   * Select the five most recent qualifying posts from validated candidates.
   *
   * Ordering: newest first by publication date. Posts with missing/invalid
   * dates are sorted after dated posts and never falsely classified as newest.
   *
   * Time: O(n log n) for sorting. Space: O(n) for the sorted array.
   */
  private selectTopFive(
    candidates: ValidatedPostCandidate[],
    requestedLimit: number,
  ): FivePostSelection {
    const targetCount = Math.min(requestedLimit, MAX_POSTS_PER_RUN);

    // Separate dated and undated posts
    const dated: ValidatedPostCandidate[] = [];
    const undated: ValidatedPostCandidate[] = [];

    for (const candidate of candidates) {
      if (candidate.metadataValidation.dateValid && candidate.metadataValidation.dateNormalised) {
        dated.push(candidate);
      } else {
        undated.push(candidate);
      }
    }

    // Sort dated posts newest first
    dated.sort((a, b) => {
      const dateA = new Date(a.metadataValidation.dateNormalised!).getTime();
      const dateB = new Date(b.metadataValidation.dateNormalised!).getTime();
      return dateB - dateA;
    });

    // Undated posts go after dated posts (preserve original order among them)
    const ordered = [...dated, ...undated];

    // Select top N
    const selected = ordered.slice(0, targetCount);
    const actualCount = selected.length;

    let completionStatus: FivePostSelection["completionStatus"] = "complete";
    let reason: string | null = null;
    const warnings: string[] = [];

    if (actualCount === 0) {
      completionStatus = "failed";
      reason = "No posts were found for the search phrase.";
    } else if (actualCount < targetCount) {
      completionStatus = "partial";
      reason = `Only ${actualCount} of ${targetCount} requested posts were found.`;
    }

    // Add relevance-based warnings
    const irrelevantCount = selected.filter(
      (c) => c.relevanceValidation.status === "irrelevant",
    ).length;
    if (irrelevantCount > 0) {
      warnings.push(
        `${irrelevantCount} selected post(s) marked as not relevant to the search phrase.`,
      );
    }

    // Add undated post warnings
    const undatedSelected = selected.filter((c) => !c.metadataValidation.dateValid);
    if (undatedSelected.length > 0) {
      warnings.push(
        `${undatedSelected.length} selected post(s) have missing or invalid publication dates.`,
      );
    }

    return {
      posts: selected,
      targetCount,
      actualCount,
      completionStatus,
      reason,
      warnings,
    };
  }
}
