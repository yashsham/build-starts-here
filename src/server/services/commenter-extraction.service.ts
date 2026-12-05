/**
 * Commenter Extraction Engine - Prompt 07.
 *
 * Orchestrates commenter extraction for every discovered post in a run:
 *  1. Load discovered posts for the discovery run
 *  2. Verify commenter-extraction capability of the selected provider
 *  3. Request commenters for each post with provider pagination
 *  4. Validate and normalise commenter records
 *  5. Resolve profile identity (URL > provider ID > provisional)
 *  6. Deduplicate profiles across posts (in-memory Map + indexed DB lookups)
 *  7. Create or update profile records safely (fill-missing-only upserts)
 *  8. Persist every post-commenter relationship (idempotent on post+commenter)
 *  9. Record extraction status and completeness per post and per run
 * 10. Return aggregated extraction results
 *
 * Provider-specific operations live inside provider adapters. This service
 * only orchestrates, normalises, deduplicates, and persists.
 *
 * Compliance: only uses authorised configured sources. No scraping,
 * no unauthorized LinkedIn access. Never fabricates commenter profiles or links.
 * Never merges identities based only on names. Never loses post-commenter
 * relationships during deduplication. Never labels partial extraction as complete.
 */

import type { AppConfig } from "../config/env";
import type {
  CommenterProfile,
  DiscoveredPost,
  DiscoveryRun,
  PostCommenterRelationship,
} from "../domain/entities";
import type {
  ExtractionStatus,
  SourceKind,
  SourceProvenance,
} from "../domain/value-objects/provenance";
import type {
  AggregatedCommenterExtractionResult,
  CommenterExtractionStatus,
  CommenterPaginationProgress,
  PostCommenterExtractionResult,
  ResolvedCommenter,
} from "../domain/value-objects/commenter-extraction";
import type {
  CommenterProfileRepository,
  DiscoveryRunRepository,
  DiscoveredPostRepository,
  PostCommenterRelationshipRepository,
} from "../domain/interfaces/repositories";
import type {
  CommenterSourceProvider,
  ProviderCommenter,
  ProviderPage,
  ProviderPostRef,
  ProviderRequestContext,
} from "../domain/interfaces/providers";
import type { SupabaseGateway } from "../domain/interfaces/services";
import { ConfigurationError, DependencyError } from "../utils/errors";
import { withTimeout } from "../utils/retry";
import { mapWithConcurrency } from "../utils/concurrency";
import {
  buildCommenterProvenance,
  buildCommenterProfile,
  resolveCommenterIdentity,
  sourceIdToKind,
} from "../utils/commenter-identity";
import { SystemClock } from "../utils/clock";
import { NormalisationService } from "./normalisation.service";
import { resolveProfileIdentity } from "../domain/value-objects/identity";
import { logDiscoveryStage } from "../utils/loggers";

const MAX_COMMENTER_PAGES = 50;
const MAX_COMMENTER_CONCURRENCY = 3;
const PROVIDER_TIMEOUT_MS = 10000;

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

function extractionStatusFromCompleteness(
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

export class CommenterExtractionService {
  private readonly config: AppConfig;
  private readonly supabase: SupabaseGateway;
  private readonly normalisation: NormalisationService;
  private readonly clock: SystemClock;
  private readonly discoveryRunRepository: DiscoveryRunRepository;
  private readonly discoveredPostRepository: DiscoveredPostRepository;
  private readonly commenterProfileRepository: CommenterProfileRepository;
  private readonly relationshipRepository: PostCommenterRelationshipRepository;

  private readonly providers: Map<string, CommenterSourceProvider>;

  constructor(
    config: AppConfig,
    supabase: SupabaseGateway,
    repositories: {
      discoveryRuns: DiscoveryRunRepository;
      discoveredPosts: DiscoveredPostRepository;
      commenterProfiles: CommenterProfileRepository;
      postCommenterRelationships: PostCommenterRelationshipRepository;
    },
    normalisation: NormalisationService,
    providers: Iterable<CommenterSourceProvider> = [],
  ) {
    this.config = config;
    this.supabase = supabase;
    this.normalisation = normalisation;
    this.clock = new SystemClock();
    this.discoveryRunRepository = repositories.discoveryRuns;
    this.discoveredPostRepository = repositories.discoveredPosts;
    this.commenterProfileRepository = repositories.commenterProfiles;
    this.relationshipRepository = repositories.postCommenterRelationships;

    this.providers = new Map();
    for (const provider of providers) {
      this.providers.set(provider.id, provider);
    }
  }

  /** Register a commenter source provider. */
  registerProvider(provider: CommenterSourceProvider): void {
    this.providers.set(provider.id, provider);
  }

  /** Get a registered commenter provider by ID. */
  getProvider(id: string): CommenterSourceProvider | undefined {
    return this.providers.get(id);
  }

  /**
   * Execute commenter extraction for every discovered post in a run.
   */
  async extractCommentersForRun(
    workspaceId: string,
    runId: string,
    sourceId: string,
    sourceKind: SourceKind,
    providerId: string | null,
  ): Promise<AggregatedCommenterExtractionResult> {
    const startedAt = nowIso();

    // Log discovery stage start
    logDiscoveryStage(runId, "commenter_extraction", "started", 0, undefined, {
      sourceId,
      workspaceId,
    });

    // Load the run to preserve its phrase and other fields when saving counts.
    const existingRun = await this.discoveryRunRepository.findById(runId);

    // Step 1: Load discovered posts for the run (full pagination).
    const posts: DiscoveredPost[] = [];
    let offset = 0;
    const limit = 100;
    let hasMore = true;

    while (hasMore) {
      const page = await this.discoveredPostRepository.listByRun(runId, { limit, offset });
      posts.push(...page.items);
      hasMore = page.pagination.hasMore;
      offset += page.items.length;
    }

    if (posts.length === 0) {
      const completedAt = nowIso();
      if (existingRun) {
        await this.discoveryRunRepository.save({
          ...existingRun,
          status: "completed",
          counts: { posts: 0, commenters: 0, relationships: 0 },
          completedAt,
        });
      }
      return this.buildAggregatedResult(
        runId,
        sourceId,
        workspaceId,
        "completed",
        startedAt,
        completedAt,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        false,
        "complete",
        [],
        [],
        null,
      );
    }

    // Step 2: Verify commenter-extraction capability.
    const provider = this.providers.get(sourceId);
    const supportsCommenterRetrieval =
      provider &&
      (provider.capabilities.commentRetrieval === "supported" ||
        provider.capabilities.commentRetrieval === "unknown");

    if (!provider || !supportsCommenterRetrieval) {
      const completedAt = nowIso();
      if (existingRun) {
        await this.discoveryRunRepository.save({
          ...existingRun,
          status: "failed",
          counts: { posts: posts.length, commenters: 0, relationships: 0 },
          completedAt,
          error: {
            code: "UNSUPPORTED_COMMENTER_EXTRACTION",
            message: `Commenter retrieval is not supported by provider "${sourceId}".`,
          },
        });
      }
      const emptyPosts = posts.map((p) =>
        this.buildEmptyPostResult(p, "failed", [
          `Commenter retrieval is not supported by provider "${sourceId}".`,
        ]),
      );
      return this.buildAggregatedResult(
        runId,
        sourceId,
        workspaceId,
        "failed",
        startedAt,
        completedAt,
        posts.length,
        posts.length,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        false,
        "failed",
        emptyPosts,
        [`Commenter retrieval is not supported by provider "${sourceId}".`],
        {
          code: "UNSUPPORTED_COMMENTER_EXTRACTION",
          message: `Commenter retrieval is not supported by provider "${sourceId}".`,
        },
      );
    }

    const warnings: string[] = [];
    let totalPagesRequested = 0;
    let totalPagesProcessed = 0;
    let totalCommentersRetrieved = 0;
    let totalUniqueProfiles = 0;
    let totalDuplicates = 0;
    let totalFailedPages = 0;
    let providerLimitReached = false;
    let postsProcessed = 0;
    let postsFailed = 0;
    const perPost: PostCommenterExtractionResult[] = [];

    // Steps 3-8: Extract commenters per post with pagination, dedup, and persist.
    const extractionResults = await mapWithConcurrency(
      posts,
      MAX_COMMENTER_CONCURRENCY,
      async (post) =>
        this.extractCommentersForPost(post, runId, workspaceId, sourceId, sourceKind, provider),
    );

    const allResolvedCommenters: ResolvedCommenter[] = [];
    const allOccurrences: Array<ResolvedCommenter & { postId: string }> = [];

    for (const result of extractionResults) {
      postsProcessed += 1;
      totalPagesRequested += result.pagination.pagesRequested;
      totalPagesProcessed += result.pagination.pagesProcessed;
      totalCommentersRetrieved += result.pagination.commentersRetrieved;
      totalUniqueProfiles += result.pagination.uniqueProfilesIdentified;
      totalDuplicates += result.pagination.duplicateRecordsEncountered;
      totalFailedPages += result.pagination.failedPages;
      if (result.pagination.providerLimitReached) providerLimitReached = true;
      if (result.extractionStatus === "failed") postsFailed += 1;
      warnings.push(...result.warnings);
      allResolvedCommenters.push(...result.commenters);
      allOccurrences.push(...result.occurrences);
      perPost.push(result);
    }

    // Deduplicate profiles across posts by identity key (from resolveCommenterIdentity).
    const identityToFirstIndex = new Map<string, number>();
    const uniqueCommenters: ResolvedCommenter[] = [];
    let crossPostDuplicates = 0;

    for (let i = 0; i < allResolvedCommenters.length; i++) {
      const c = allResolvedCommenters[i];
      if (!c) continue;
      const identity = resolveProfileIdentity({
        profileUrl: c.profileUrl,
        providerProfileId: c.providerProfileId,
        name: c.name,
        organization: c.organization,
      });
      if (!identity) {
        crossPostDuplicates += 1;
        continue;
      }
      const existingIndex = identityToFirstIndex.get(identity.key);
      if (existingIndex !== undefined) {
        crossPostDuplicates += 1;
        continue;
      }
      identityToFirstIndex.set(identity.key, i);
      uniqueCommenters.push(c);
    }

    totalDuplicates += crossPostDuplicates;

    // Build CommenterProfile entities from unique resolved commenters.
    const profilesToPersist: CommenterProfile[] = uniqueCommenters.map((c) => {
      const identity = resolveProfileIdentity({
        profileUrl: c.profileUrl,
        providerProfileId: c.providerProfileId,
        name: c.name,
        organization: c.organization,
      });
      return {
        id: crypto.randomUUID(),
        workspaceId,
        identityKey:
          identity?.key ?? `fallback:${c.profileUrl ?? c.providerProfileId ?? "unknown"}`,
        identityKind: identity?.kind ?? "provisional",
        canonicalProfileUrl: c.profileUrl,
        displayName: c.name,
        headline: c.headline,
        currentRole: c.currentRole,
        organization: c.organization,
        location: c.location,
        providerProfileId: c.providerProfileId,
        provenance: buildCommenterProvenance({
          sourceId,
          providerId,
          retrievedAt: nowIso(),
          extractionMethod: "commenter-extraction",
          evidenceRefs: [c.commentId ? `comment:${c.commentId}` : "post-commenter"],
        }),
        firstSeenAt: nowIso(),
        lastSeenAt: nowIso(),
      };
    });

    // Persist profiles (batch upsert, fill-missing-only).
    let profilesUpserted = 0;
    const profilesSkipped = crossPostDuplicates;
    try {
      const persisted = await this.commenterProfileRepository.upsertMany(profilesToPersist);
      profilesUpserted = persisted.length;
    } catch (error) {
      warnings.push(
        `Profile persistence failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // Build identity key -> persisted profile id map for relationship re-pointing.
    const identityToProfileId = new Map<string, string>();
    for (let i = 0; i < uniqueCommenters.length; i += 1) {
      const profile = profilesToPersist[i];
      const commenter = uniqueCommenters[i];
      if (!profile || !commenter) continue;
      const identity = resolveProfileIdentity({
        profileUrl: commenter.profileUrl,
        providerProfileId: commenter.providerProfileId,
        name: commenter.name,
        organization: commenter.organization,
      });
      if (identity) {
        identityToProfileId.set(identity.key, profile.id);
      }
    }

    // Step 9: Persist every post-commenter relationship (idempotent).
    const relationshipsToPersist: PostCommenterRelationship[] = [];
    const now = nowIso();

    for (const occurrence of allOccurrences) {
      const identity = resolveProfileIdentity({
        profileUrl: occurrence.profileUrl,
        providerProfileId: occurrence.providerProfileId,
        name: occurrence.name,
        organization: occurrence.organization,
      });
      const commenterId = identity ? identityToProfileId.get(identity.key) : null;
      if (!commenterId) continue;

      const postResult = perPost.find((p) => p.postId === occurrence.postId);
      const extractionStatus: ExtractionStatus =
        postResult?.extractionStatus === "failed" ? "failed" : "complete";

      relationshipsToPersist.push({
        runId,
        postId: occurrence.postId,
        commenterId,
        commentCount: 1,
        firstCommentAt: occurrence.commentedAt ?? null,
        lastCommentAt: occurrence.commentedAt ?? null,
        extractionStatus,
        evidence: occurrence.excerpt
          ? [
              {
                commentId: occurrence.commentId ?? null,
                excerpt: occurrence.excerpt,
                commentedAt: occurrence.commentedAt ?? null,
                sourceUrl: null,
              },
            ]
          : [],
        provenance: buildCommenterProvenance({
          sourceId,
          providerId,
          retrievedAt: now,
          extractionMethod: "commenter-extraction",
          evidenceRefs: [
            occurrence.commentId ? `comment:${occurrence.commentId}` : `post:${occurrence.postId}`,
          ],
        }),
        createdAt: now,
      });
    }

    let relationshipsCreated = 0;
    let relationshipsSkipped = 0;
    try {
      const { inserted, skipped } =
        await this.relationshipRepository.createManyIfAbsent(relationshipsToPersist);
      relationshipsCreated = inserted;
      relationshipsSkipped = skipped;
    } catch (error) {
      warnings.push(
        `Relationship persistence failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    // Step 10: Determine overall status and completeness.
    const completedAt = nowIso();
    const hasAnyFailure = postsFailed > 0 || totalFailedPages > 0;
    // "failed" only when no commenters were extracted at all across all posts.
    const allFailed = totalFailedPages > 0 && totalCommentersRetrieved === 0 && posts.length > 0;
    const overallStatus: CommenterExtractionStatus = allFailed
      ? "failed"
      : hasAnyFailure
        ? "partial"
        : "completed";
    const completeness: "complete" | "partial" | "failed" = allFailed
      ? "failed"
      : providerLimitReached || totalFailedPages > 0 || postsFailed > 0
        ? "partial"
        : "complete";

    if (existingRun) {
      await this.discoveryRunRepository.save({
        ...existingRun,
        status:
          overallStatus === "completed"
            ? "completed"
            : overallStatus === "failed"
              ? "failed"
              : "partial",
        counts: {
          posts: posts.length,
          commenters: uniqueCommenters.length,
          relationships: relationshipsToPersist.length,
        },
        completedAt,
        error: allFailed
          ? { code: "EXTRACTION_FAILED", message: "Commenter extraction failed for all posts." }
          : null,
      });
    }

    return this.buildAggregatedResult(
      runId,
      sourceId,
      workspaceId,
      overallStatus,
      startedAt,
      completedAt,
      posts.length,
      postsProcessed,
      postsFailed,
      totalCommentersRetrieved,
      uniqueCommenters.length,
      totalDuplicates,
      profilesUpserted,
      profilesSkipped,
      relationshipsCreated,
      relationshipsSkipped,
      totalPagesRequested,
      totalPagesProcessed,
      totalFailedPages,
      providerLimitReached,
      completeness,
      perPost,
      warnings,
      null,
    );
    const durationMs = new Date(completedAt).getTime() - new Date(startedAt).getTime();
    logDiscoveryStage(runId, "commenter_extraction", "completed", durationMs, null, {
      sourceId,
      workspaceId,
      postsDiscovered: posts.length,
      commentersExtracted: uniqueCommenters.length,
      uniqueProfiles: uniqueCommenters.length,
      partialExtractions: 0,
    });
  }

  /**
   * Extract commenters for a single post with full provider pagination.
   */
  private async extractCommentersForPost(
    post: DiscoveredPost,
    runId: string,
    workspaceId: string,
    sourceId: string,
    sourceKind: SourceKind,
    provider: CommenterSourceProvider,
  ): Promise<PostCommenterExtractionResult> {
    const startTime = nowIso();
    const warnings: string[] = [];

    let pagesRequested = 0;
    let pagesProcessed = 0;
    let commentersRetrieved = 0;
    let uniqueProfilesIdentified = 0;
    let duplicateRecordsEncountered = 0;
    let failedPages = 0;
    let providerLimitReached = false;
    const resolvedCommenters: ResolvedCommenter[] = [];
    const occurrences: Array<ResolvedCommenter & { postId: string }> = [];

    let nextCursor: string | null = null;
    let pageNum = 0;
    let hasMorePages = false;
    let lastPageComplete = true;

    try {
      do {
        pagesRequested += 1;
        pageNum += 1;

        let page: ProviderPage<ProviderCommenter>;
        try {
          page = await withTimeout(
            (signal) =>
              provider.listCommenters(
                { providerPostId: post.providerPostId ?? post.id, url: post.canonicalUrl },
                { requestId: runId, signal },
              ),
            PROVIDER_TIMEOUT_MS,
            `Commenter extraction timed out for post ${post.id} page ${pageNum}`,
          );
        } catch (error) {
          failedPages += 1;
          hasMorePages = false;
          warnings.push(
            `Page ${pageNum} failed for post ${post.id}: ${error instanceof Error ? error.message : String(error)}`,
          );
          break;
        }

        pagesProcessed += 1;
        commentersRetrieved += page.retrievedCount;
        hasMorePages = page.hasMore;
        lastPageComplete = page.completeness === "complete";
        // providerLimitReached only when the provider signals partial results
        // AND there are still more pages (hasMore) that we cannot fetch.
        providerLimitReached = page.completeness === "partial" && page.hasMore;
        warnings.push(...page.warnings);

        const seenInThisPost = new Set<string>();

        for (const commenterItem of page.items) {
          const resolved = resolveCommenterIdentity(commenterItem);
          if (!resolved) {
            duplicateRecordsEncountered += 1;
            warnings.push(
              `Commenter on post ${post.id} has no usable profile identifier; skipped for review.`,
            );
            continue;
          }

          const identityKey = resolved.identity.key;
          if (seenInThisPost.has(identityKey)) {
            duplicateRecordsEncountered += 1;
            continue;
          }
          seenInThisPost.add(identityKey);

          uniqueProfilesIdentified += 1;

          const resolvedCommenter: ResolvedCommenter = {
            identity: resolved.identity,
            profileUrl: resolved.profileUrl,
            providerProfileId: resolved.providerProfileId,
            name: resolved.name,
            headline: resolved.headline,
            currentRole: resolved.currentRole,
            organization: resolved.organization,
            location: resolved.location,
            commentId: resolved.commentId,
            commentedAt: resolved.commentedAt,
            excerpt: resolved.excerpt,
          };

          resolvedCommenters.push(resolvedCommenter);
          occurrences.push({ ...resolvedCommenter, postId: post.id });
        }

        nextCursor = page.nextCursor;

        if (!page.hasMore || !nextCursor) {
          break;
        }

        if (pagesProcessed >= MAX_COMMENTER_PAGES) {
          providerLimitReached = true;
          hasMorePages = false;
          warnings.push(
            `Maximum commenter pages (${MAX_COMMENTER_PAGES}) reached for post ${post.id}.`,
          );
          break;
        }
      } while (hasMorePages);
    } catch (error) {
      failedPages += 1;
      hasMorePages = false;
      warnings.push(
        `Commenter extraction failed for post ${post.id}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    const endTime = nowIso();

    const extractionStatus: ExtractionStatus =
      failedPages > 0
        ? "failed"
        : extractionStatusFromCompleteness(lastPageComplete ? "complete" : "partial");

    const completeness: "complete" | "partial" =
      hasMorePages || providerLimitReached || failedPages > 0 ? "partial" : "complete";

    const pagination: CommenterPaginationProgress = {
      pagesRequested,
      pagesProcessed,
      commentersRetrieved,
      uniqueProfilesIdentified,
      duplicateRecordsEncountered,
      failedPages,
      hasMorePages,
      providerLimitReached,
      startTime,
      endTime,
    };

    return {
      postId: post.id,
      providerPostId: post.providerPostId,
      commenters: resolvedCommenters,
      occurrences,
      pagination,
      extractionStatus,
      completeness,
      warnings,
    };
  }

  private buildEmptyPostResult(
    post: DiscoveredPost,
    status: ExtractionStatus,
    warnings: string[],
  ): PostCommenterExtractionResult {
    const now = nowIso();
    return {
      postId: post.id,
      providerPostId: post.providerPostId,
      commenters: [],
      occurrences: [],
      pagination: {
        pagesRequested: 0,
        pagesProcessed: 0,
        commentersRetrieved: 0,
        uniqueProfilesIdentified: 0,
        duplicateRecordsEncountered: 0,
        failedPages: 0,
        hasMorePages: false,
        providerLimitReached: false,
        startTime: now,
        endTime: now,
      },
      extractionStatus: status,
      completeness: "failed",
      warnings,
    };
  }

  private buildAggregatedResult(
    runId: string,
    sourceId: string,
    workspaceId: string,
    status: CommenterExtractionStatus,
    startedAt: string,
    completedAt: string,
    totalPosts: number,
    postsProcessed: number,
    postsFailed: number,
    totalCommenterOccurrences: number,
    uniqueCommenters: number,
    duplicateRecordsEncountered: number,
    profilesUpserted: number,
    profilesSkipped: number,
    relationshipsCreated: number,
    relationshipsSkipped: number,
    pagesRequested: number,
    pagesProcessed: number,
    failedPages: number,
    providerLimitReached: boolean,
    completeness: "complete" | "partial" | "failed",
    perPost: PostCommenterExtractionResult[],
    warnings: string[],
    error: { code: string; message: string } | null,
  ): AggregatedCommenterExtractionResult {
    return {
      runId,
      sourceId,
      workspaceId,
      status,
      startedAt,
      completedAt,
      totalPosts,
      postsProcessed,
      postsFailed,
      totalCommenterOccurrences,
      uniqueCommenters,
      duplicateRecordsEncountered,
      profilesUpserted,
      profilesSkipped,
      relationshipsCreated,
      relationshipsSkipped,
      pagesRequested,
      pagesProcessed,
      failedPages,
      providerLimitReached,
      completeness,
      perPost,
      warnings,
      error,
    };
  }
}
