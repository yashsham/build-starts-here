import type { AppConfig } from "../config/env";
import type {
  DiscoveryRun,
  DiscoveryRunStatus,
  DiscoveredPost,
  CommenterProfile,
  PostCommenterRelationship,
} from "../domain/entities";
import type {
  ExtractionStatus,
  SourceKind,
  SourceProvenance,
} from "../domain/value-objects/provenance";
import type {
  DiscoveryResult,
  DiscoveredPostResult,
  CommenterResult,
  PersistenceOutcome,
  AcquisitionSourceConfig,
} from "../domain/value-objects/acquisition";
import type {
  DiscoveryRunRepository,
  DiscoveredPostRepository,
  CommenterProfileRepository,
  PostCommenterRelationshipRepository,
  ProfileAnalysisRepository,
  RelevanceScoreRepository,
  DataSourceRepository,
} from "../domain/interfaces/repositories";
import type {
  PostSearchProvider,
  CommenterSourceProvider,
  ProviderRequestContext,
  ProviderPage,
  ProviderPost,
  ProviderCommenter,
} from "../domain/interfaces/providers";
import type { SupabaseGateway } from "../domain/interfaces/services";
import { DependencyError, ConfigurationError } from "../utils/errors";
import { mapWithConcurrency } from "../utils/concurrency";
import { withTimeout } from "../utils/retry";
import { NormalisationService } from "./normalisation.service";
import { SystemClock } from "../utils/clock";

const MAX_POSTS_PER_RUN = 5;
const MAX_COMMENTER_CONCURRENCY = 3;
const PROVIDER_TIMEOUT_MS = 10000;

const DEMO_SOURCE_ID = "demo-dataset";
const UPLOAD_SOURCE_ID = "uploaded-dataset";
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
 * Per-post commenter extraction result used internally.
 */
interface PostExtractionResult {
  postId: string;
  commenters: CommenterProfile[];
  relationships: PostCommenterRelationship[];
  extractionStatus: ExtractionStatus;
}

/**
 * Acquisition service: orchestrates the full data acquisition pipeline.
 *
 * Responsibilities:
 * - Create discovery runs
 * - Discover posts (provider search, manual URLs, upload, demo)
 * - Extract commenters per post
 * - Persist posts, commenters, relationships to Supabase via repositories
 * - Track extraction status and provenance at every step
 * - Handle partial failures gracefully
 *
 * Compliance: only uses authorised configured sources. No scraping,
 * no unauthorized LinkedIn access.
 */
export class AcquisitionService {
  private readonly config: AppConfig;
  private readonly supabase: SupabaseGateway;
  private readonly normalisation: NormalisationService;
  private readonly clock: SystemClock;
  private readonly discoveryRunRepository: DiscoveryRunRepository;
  private readonly discoveredPostRepository: DiscoveredPostRepository;
  private readonly commenterProfileRepository: CommenterProfileRepository;
  private readonly relationshipRepository: PostCommenterRelationshipRepository;
  private readonly profileAnalysisRepository: ProfileAnalysisRepository;
  private readonly relevanceScoreRepository: RelevanceScoreRepository;
  private readonly dataSourceRepository: DataSourceRepository;

  private readonly providers: Map<string, PostSearchProvider & CommenterSourceProvider>;

  constructor(
    config: AppConfig,
    supabase: SupabaseGateway,
    repositories: {
      discoveryRuns: DiscoveryRunRepository;
      discoveredPosts: DiscoveredPostRepository;
      commenterProfiles: CommenterProfileRepository;
      postCommenterRelationships: PostCommenterRelationshipRepository;
      profileAnalyses: ProfileAnalysisRepository;
      relevanceScores: RelevanceScoreRepository;
      dataSources: DataSourceRepository;
    },
    normalisation: NormalisationService,
    providers: Iterable<PostSearchProvider & CommenterSourceProvider> = [],
  ) {
    this.config = config;
    this.supabase = supabase;
    this.normalisation = normalisation;
    this.clock = new SystemClock();
    this.discoveryRunRepository = repositories.discoveryRuns;
    this.discoveredPostRepository = repositories.discoveredPosts;
    this.commenterProfileRepository = repositories.commenterProfiles;
    this.relationshipRepository = repositories.postCommenterRelationships;
    this.profileAnalysisRepository = repositories.profileAnalyses;
    this.relevanceScoreRepository = repositories.relevanceScores;
    this.dataSourceRepository = repositories.dataSources;

    this.providers = new Map();
    for (const provider of providers) {
      this.providers.set(provider.id, provider);
    }
  }

  /**
   * Register a provider for use in acquisition.
   */
  registerProvider(provider: PostSearchProvider & CommenterSourceProvider): void {
    this.providers.set(provider.id, provider);
  }

  /**
   * Get a registered provider by ID.
   */
  getProvider(id: string): (PostSearchProvider & CommenterSourceProvider) | undefined {
    return this.providers.get(id);
  }

  /**
   * Execute a full discovery run end-to-end.
   */
  async executeDiscoveryRun(
    workspaceId: string,
    sourceConfig: AcquisitionSourceConfig,
    phrase: string,
    postUrls?: string[],
    requestedPostLimit = MAX_POSTS_PER_RUN,
    idempotencyKey?: string,
    userId?: string,
  ): Promise<PersistenceOutcome> {
    const runId = crypto.randomUUID();
    const startedAt = nowIso();

    // 1. Create the discovery run
    const run: DiscoveryRun = {
      id: runId,
      workspaceId,
      userId: userId ?? null,
      phrase,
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

    const warnings: string[] = [];

    try {
      // 2. Discover posts via the configured source
      const discoveryResult = await this.discoverPosts(sourceConfig, phrase, postUrls, runId);

      // 3. Persist posts
      const postsToPersist: DiscoveredPost[] = discoveryResult.posts.map((result) => ({
        id: crypto.randomUUID(),
        runId,
        sourceId: sourceConfig.sourceId,
        providerPostId: result.post.providerPostId,
        canonicalUrl: result.post.url,
        authorName: result.post.authorName,
        authorProfileUrl: result.post.authorProfileUrl,
        publishedAt: result.post.publishedAt,
        snippet: result.post.snippet,
        matchedPhrase: result.post.matchedPhrase,
        extractionStatus: result.extractionStatus,
        provenance: buildProvenance(
          sourceConfig.sourceId,
          sourceConfig.kind,
          sourceConfig.providerId,
          "provider-discovery",
          [`run:${runId}`],
        ),
        createdAt: nowIso(),
      }));

      await this.discoveredPostRepository.upsertMany(postsToPersist);

      warnings.push(...discoveryResult.warnings);

      // 4. Extract commenters for each post (bounded concurrency)
      const extractionResults = await mapWithConcurrency(
        discoveryResult.posts,
        MAX_COMMENTER_CONCURRENCY,
        async (postResult): Promise<PostExtractionResult | null> => {
          const post = postsToPersist.find(
            (p) =>
              p.providerPostId === postResult.post.providerPostId &&
              p.canonicalUrl === postResult.post.url,
          );
          if (!post) return null;

          const provider = this.providers.get(sourceConfig.sourceId);
          if (
            !provider ||
            typeof (provider as CommenterSourceProvider).listCommenters !== "function"
          ) {
            return {
              postId: post.id,
              commenters: [],
              relationships: [],
              extractionStatus: "pending",
            };
          }

          const commenterProvider = provider as CommenterSourceProvider;
          const commenterPage = await withTimeout(
            (signal) =>
              commenterProvider.listCommenters(
                { providerPostId: post.providerPostId ?? post.id, url: post.canonicalUrl },
                { requestId: runId, signal },
              ),
            PROVIDER_TIMEOUT_MS,
            `Commenter extraction timed out for post ${post.id}`,
          );

          const commentersToPersist: CommenterProfile[] = [];
          const relationshipsToPersist: PostCommenterRelationship[] = [];

          for (const commenterItem of commenterPage.items) {
            const identity = this.normalisation.buildIdentityKey({
              profileUrl: commenterItem.profileUrl,
              providerProfileId: commenterItem.providerProfileId,
              name: commenterItem.name,
              organisation: commenterItem.organization,
            });

            commentersToPersist.push({
              id: crypto.randomUUID(),
              workspaceId,
              identityKey: identity.key,
              identityKind: identity.kind === "url" ? "canonical_url" : identity.kind,
              canonicalProfileUrl: identity.canonicalUrl,
              displayName: commenterItem.name,
              headline: commenterItem.headline,
              currentRole: commenterItem.currentRole,
              organization: commenterItem.organization,
              location: commenterItem.location,
              providerProfileId: commenterItem.providerProfileId,
              provenance: buildProvenance(
                sourceConfig.sourceId,
                sourceConfig.kind,
                sourceConfig.providerId,
                "commenter-extraction",
                [`post:${post.id}`, `comment:${commenterItem.commentId ?? "unknown"}`],
              ),
              firstSeenAt: nowIso(),
              lastSeenAt: nowIso(),
            });

            const newCommenter = commentersToPersist[commentersToPersist.length - 1];
            if (!newCommenter) continue;

            relationshipsToPersist.push({
              runId,
              postId: post.id,
              commenterId: newCommenter.id,
              commentCount: 1,
              firstCommentAt: commenterItem.commentedAt ?? null,
              lastCommentAt: commenterItem.commentedAt ?? null,
              extractionStatus: commenterItem.commentedAt ? "complete" : "pending",
              evidence: [],
              provenance: buildProvenance(
                sourceConfig.sourceId,
                sourceConfig.kind,
                sourceConfig.providerId,
                "relationship-extraction",
                [`post:${post.id}`],
              ),
              createdAt: nowIso(),
            });
          }

          return {
            postId: post.id,
            commenters: commentersToPersist,
            relationships: relationshipsToPersist,
            extractionStatus: commenterPage.completeness === "complete" ? "complete" : "partial",
          };
        },
      );

      // 5. Persist commenters (deduplicated) and relationships
      const allCommenters: CommenterProfile[] = [];
      const allRelationships: PostCommenterRelationship[] = [];

      for (const result of extractionResults) {
        if (!result) continue;
        allCommenters.push(...result.commenters);
        allRelationships.push(...result.relationships);
      }

      // Deduplicate commenters by identity key
      const dedupInput = allCommenters.map((c, i) => ({
        profileUrl: c.canonicalProfileUrl,
        providerProfileId: c.providerProfileId,
        name: c.displayName,
        organisation: c.organization,
        index: i,
      }));

      const dedupResult = this.normalisation.deduplicateCommenters(dedupInput);
      const uniqueCommenters: CommenterProfile[] = [];
      for (const item of dedupResult.unique) {
        const commenter = allCommenters[item.index];
        if (commenter) uniqueCommenters.push(commenter);
      }

      for (const commenter of uniqueCommenters) {
        await this.commenterProfileRepository.upsert(commenter);
      }

      // Remap relationship commenterIds to deduplicated profile IDs
      const dedupedRelationships = allRelationships.map((rel) => {
        const originalIndex = allCommenters.findIndex((c) => c.id === rel.commenterId);
        if (originalIndex === -1) return rel;
        const dedupedIndex = dedupResult.indexMap.get(originalIndex);
        if (dedupedIndex === undefined) return rel;
        const dedupedCommenter = uniqueCommenters[dedupedIndex];
        if (!dedupedCommenter) return rel;
        return { ...rel, commenterId: dedupedCommenter.id };
      });

      await this.relationshipRepository.createManyIfAbsent(dedupedRelationships);

      // 6. Update run status and counts
      const completedAt = nowIso();
      const finalStatus: DiscoveryRunStatus =
        discoveryResult.completeness === "complete" ? "completed" : "partial";

      await this.discoveryRunRepository.save({
        ...run,
        status: finalStatus,
        counts: {
          posts: postsToPersist.length,
          commenters: uniqueCommenters.length,
          relationships: dedupedRelationships.length,
        },
        completedAt,
      });

      return {
        runId,
        postsInserted: postsToPersist.length,
        postsSkipped: 0,
        commentersInserted: uniqueCommenters.length,
        commentersSkipped: 0,
        relationshipsInserted: dedupedRelationships.length,
        relationshipsSkipped: 0,
        analysesInserted: 0,
        scoresInserted: 0,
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
          message: error instanceof Error ? error.message : "Discovery run failed.",
        },
      });
      throw error;
    }
  }

  /**
   * Discover posts via the configured source.
   */
  private async discoverPosts(
    sourceConfig: AcquisitionSourceConfig,
    phrase: string,
    postUrls?: string[],
    runId?: string,
  ): Promise<DiscoveryResult> {
    switch (sourceConfig.kind) {
      case "demo": {
        const provider = this.providers.get(DEMO_SOURCE_ID);
        if (!provider) {
          throw new ConfigurationError("Demo provider is not registered.");
        }

        const result = await provider.searchPosts(
          { phrase, limit: MAX_POSTS_PER_RUN, since: null, locale: null },
          { requestId: runId ?? "demo" },
        );

        return {
          posts: result.items.map((item) => ({
            post: {
              providerPostId: item.providerPostId,
              url: item.url,
              authorName: item.authorName,
              authorProfileUrl: item.authorProfileUrl,
              publishedAt: item.publishedAt,
              snippet: item.snippet,
              matchedPhrase: phrase,
            },
            extractionStatus: extractStatusFromCompleteness(result.completeness),
            sourceReference: { provider: "demo-dataset", itemId: item.providerPostId },
          })),
          totalRequested: MAX_POSTS_PER_RUN,
          totalReturned: result.items.length,
          completeness: result.completeness,
          warnings: result.warnings,
        };
      }

      case "manual_urls": {
        if (!postUrls || postUrls.length === 0) {
          return {
            posts: [],
            totalRequested: 0,
            totalReturned: 0,
            completeness: "unknown",
            warnings: ["No post URLs provided for manual URL source."],
          };
        }

        const provider = this.providers.get(MANUAL_URLS_SOURCE_ID) as unknown as {
          validateAndDeduplicate(urls: string[]): {
            valid: string[];
            rejected: Array<{ url: string; reason: string }>;
          };
          toProviderPosts(urls: string[]): ProviderPost[];
        };

        const { valid, rejected } = provider.validateAndDeduplicate(postUrls);
        const providerPosts = provider.toProviderPosts(valid);

        return {
          posts: providerPosts.map((item) => ({
            post: {
              providerPostId: item.providerPostId,
              url: item.url,
              authorName: item.authorName,
              authorProfileUrl: item.authorProfileUrl,
              publishedAt: item.publishedAt,
              snippet: item.snippet,
              matchedPhrase: phrase,
            },
            extractionStatus: "pending",
            sourceReference: { provider: "manual_urls", url: item.url },
          })),
          totalRequested: postUrls.length,
          totalReturned: valid.length,
          completeness: "partial",
          warnings: [
            ...rejected.map((r) => `Rejected URL ${r.url}: ${r.reason}`),
            "Manual URL source stores post references only. Content and comments are not automatically retrieved.",
          ],
        };
      }

      case "upload": {
        return {
          posts: [],
          totalRequested: 0,
          totalReturned: 0,
          completeness: "unknown",
          warnings: ["Upload source requires a dataset file import. Use the import endpoint."],
        };
      }

      case "licensed_provider": {
        const provider = this.providers.get(LICENSED_SOURCE_ID);
        if (!provider) {
          throw new ConfigurationError("Licensed provider is not registered.");
        }

        const result = await provider.searchPosts(
          { phrase, limit: MAX_POSTS_PER_RUN, since: null, locale: null },
          { requestId: runId ?? "licensed" },
        );

        return {
          posts: result.items.map((item) => ({
            post: {
              providerPostId: item.providerPostId,
              url: item.url,
              authorName: item.authorName,
              authorProfileUrl: item.authorProfileUrl,
              publishedAt: item.publishedAt,
              snippet: item.snippet,
              matchedPhrase: phrase,
            },
            extractionStatus: extractStatusFromCompleteness(result.completeness),
            sourceReference: { provider: "licensed-provider", itemId: item.providerPostId },
          })),
          totalRequested: MAX_POSTS_PER_RUN,
          totalReturned: result.items.length,
          completeness: result.completeness,
          warnings: result.warnings,
        };
      }

      default:
        throw new ConfigurationError(`Unknown source kind: ${sourceConfig.kind}`);
    }
  }

  /**
   * Get the source configuration for a given source kind.
   */
  getSourceConfig(kind: AcquisitionSourceConfig["kind"]): AcquisitionSourceConfig | null {
    const sourceIdMap: Record<string, string> = {
      demo: DEMO_SOURCE_ID,
      upload: UPLOAD_SOURCE_ID,
      manual_urls: MANUAL_URLS_SOURCE_ID,
      licensed_provider: LICENSED_SOURCE_ID,
    };

    const sourceId = sourceIdMap[kind];
    if (!sourceId) return null;

    return {
      kind,
      sourceId,
      providerId:
        kind === "licensed_provider" ? (this.config.providers.licensed?.providerId ?? null) : null,
      enabled: kind !== "licensed_provider" || Boolean(this.config.providers.licensed),
    };
  }

  /**
   * Verify all registered providers. Returns verification status per provider.
   */
  async verifyAllProviders(): Promise<Array<{ id: string; verified: boolean; message: string }>> {
    const results: Array<{ id: string; verified: boolean; message: string }> = [];

    for (const [id, provider] of this.providers) {
      if ("verify" in provider && typeof provider.verify === "function") {
        const result = await provider.verify();
        results.push({ id, verified: result.verified, message: result.message });
      } else {
        results.push({ id, verified: false, message: "No verification method available." });
      }
    }

    return results;
  }
}
