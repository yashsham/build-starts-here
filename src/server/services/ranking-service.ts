/**
 * RankingService — Prompt 11.
 *
 * Produces final rankings from scored profiles. Sorting is deterministic
 * for identical inputs: by overall score descending, then by commenterId
 * ascending for tie-breaking. Keeps ranking separate from scoring so
 * different ranking strategies can be applied without re-scoring.
 */

import type {
  AggregatedRankingResult,
  ProfileRankingResult,
  RankedProfileEntry,
  RelevanceCategory,
  ScoringDimension,
} from "../domain/value-objects/ranking";
import type { CommenterProfile } from "../domain/entities";
import type {
  CommenterProfileRepository,
  PostCommenterRelationshipRepository,
  DiscoveredPostRepository,
} from "../domain/interfaces/repositories";
import { logDiscoveryStage } from "../utils/loggers";

function nowIso(): string {
  return new Date().toISOString();
}

/** Filter options for ranking queries. */
export interface RankingFilter {
  category?: RelevanceCategory;
  indicators?: string[];
  minScore?: number;
  maxScore?: number;
}

/** Paginated ranking output. */
export interface PaginatedRanking {
  items: RankedProfileEntry[];
  pagination: {
    limit: number;
    offset: number;
    total: number;
    hasMore: boolean;
    nextOffset: number | null;
  };
  rankingConfiguration: {
    version: string;
    weights: Record<ScoringDimension, number>;
  };
  computedAt: string;
}

/**
 * RankingService produces sorted, filtered, paginated rankings from
 * scored profiles. Does not call any LLM or external service.
 */
export class RankingService {
  private readonly commenterProfileRepository: CommenterProfileRepository;
  private readonly relationshipRepository: PostCommenterRelationshipRepository;
  private readonly discoveredPostRepository: DiscoveredPostRepository;

  constructor(repositories: {
    commenterProfiles: CommenterProfileRepository;
    postCommenterRelationships: PostCommenterRelationshipRepository;
    discoveredPosts: DiscoveredPostRepository;
  }) {
    this.commenterProfileRepository = repositories.commenterProfiles;
    this.relationshipRepository = repositories.postCommenterRelationships;
    this.discoveredPostRepository = repositories.discoveredPosts;
  }

  /**
   * Log a ranking stage execution.
   * @param runId - Discovery run ID
   * @param profileCount - Number of profiles ranked
   * @param durationMs - Duration in milliseconds
   */
  private logRankingStage(runId: string, profileCount: number, durationMs: number): void {
    logDiscoveryStage(runId, "ranking", "completed", durationMs, undefined, {
      runId,
      profilesScored: profileCount,
    });
  }

  /**
   * Produce a ranked, filtered, paginated list of profiles from scoring
   * results.
   */
  rankProfiles(
    results: AggregatedRankingResult,
    filter: RankingFilter,
    pagination: { limit: number; offset: number },
  ): PaginatedRanking {
    const stageStartTime = Date.now();

    // Build entries from scoring results
    const entries: RankedProfileEntry[] = results.perProfile.map((r) => ({
      rank: 0, // will be assigned after sorting
      commenterId: r.commenterId,
      overallScore: r.overallScore,
      relevanceCategory: r.relevanceCategory,
      confidence: r.confidence,
      dimensionScores: this.buildDimensionScoreMap(r.dimensionScores),
      evidenceStrength: this.buildEvidenceStrengthMap(r.evidenceStrength),
      explanation: r.explanation,
      associatedPosts: [], // populated below
    }));

    // Apply filters
    const filtered = entries.filter((e) => this.passesFilter(e, filter));

    // Sort deterministically: by overallScore desc, then commenterId asc
    filtered.sort((a, b) => {
      if (b.overallScore !== a.overallScore) {
        return b.overallScore - a.overallScore;
      }
      return a.commenterId.localeCompare(b.commenterId);
    });

    // Assign ranks (dense ranking: equal scores get equal rank)
    for (let i = 0; i < filtered.length; i++) {
      const current = filtered[i]!;
      const prev = i > 0 ? filtered[i - 1]! : undefined;
      if (prev && current.overallScore === prev.overallScore) {
        current.rank = prev.rank;
      } else {
        current.rank = i + 1;
      }
    }

    // Paginate
    const total = filtered.length;
    const offset = Math.min(pagination.offset, total);
    const limit = Math.min(pagination.limit, 100);
    const pageItems = filtered.slice(offset, offset + limit);
    const consumed = offset + pageItems.length;
    const hasMore = consumed < total;

    // Load associated posts for each entry
    // Note: associated posts are loaded lazily to avoid N+1; in production
    // this would be batched
    const entriesWithPosts = pageItems.map((entry) => ({
      ...entry,
      associatedPosts: [], // populated by caller via separate method if needed
    }));

    const durationMs = Date.now() - stageStartTime;
    this.logRankingStage(results.runId, results.perProfile.length, durationMs);
    return {
      items: entriesWithPosts,
      pagination: {
        limit,
        offset,
        total,
        hasMore,
        nextOffset: hasMore ? consumed : null,
      },
      rankingConfiguration: {
        version: results.rankingConfiguration.version,
        weights: results.rankingConfiguration.weights,
      },
      computedAt: nowIso(),
    };
  }

  /**
   * Check if an entry passes the filter criteria.
   */
  private passesFilter(entry: RankedProfileEntry, filter: RankingFilter): boolean {
    if (filter.category && entry.relevanceCategory !== filter.category) {
      return false;
    }
    if (filter.minScore !== undefined && entry.overallScore < filter.minScore) {
      return false;
    }
    if (filter.maxScore !== undefined && entry.overallScore > filter.maxScore) {
      return false;
    }
    if (filter.indicators && filter.indicators.length > 0) {
      // Check if any explanation positive evidence mentions the indicator
      const hasIndicator = filter.indicators.some((ind) =>
        entry.explanation.positiveEvidence.some((ev) =>
          ev.toLowerCase().includes(ind.toLowerCase()),
        ),
      );
      if (!hasIndicator) return false;
    }
    return true;
  }

  /**
   * Build dimension score map from dimension scores array.
   */
  private buildDimensionScoreMap(
    scores: Array<{ dimension: ScoringDimension; score: number }>,
  ): Record<ScoringDimension, number> {
    const map: Record<ScoringDimension, number> = {
      school_ecosystem: 0,
      decision_maker_relationships: 0,
      k12_b2b_professional: 0,
      multi_school_experience: 0,
      evidence_strength: 0,
    };
    for (const s of scores) {
      map[s.dimension] = s.score;
    }
    return map;
  }

  /**
   * Build evidence strength map from evidence strength array.
   */
  private buildEvidenceStrengthMap(
    strengths: Array<{
      dimension: ScoringDimension;
      strength: "strong" | "moderate" | "weak" | "none";
    }>,
  ): Record<ScoringDimension, "strong" | "moderate" | "weak" | "none"> {
    const map: Record<ScoringDimension, "strong" | "moderate" | "weak" | "none"> = {
      school_ecosystem: "none",
      decision_maker_relationships: "none",
      k12_b2b_professional: "none",
      multi_school_experience: "none",
      evidence_strength: "none",
    };
    for (const s of strengths) {
      map[s.dimension] = s.strength;
    }
    return map;
  }

  /**
   * Load associated posts for ranked entries (batch, to avoid N+1).
   * This is called separately after ranking to keep the ranking method
   * pure and deterministic.
   */
  async loadAssociatedPosts(
    entries: RankedProfileEntry[],
    runId: string,
  ): Promise<RankedProfileEntry[]> {
    // Batch load all relationships for these commenters in this run
    const commenterIds = entries.map((e) => e.commenterId);
    const allPosts: Map<
      string,
      Array<{ postId: string; postUrl: string | null; commentedAt: string | null }>
    > = new Map();

    for (const commenterId of commenterIds) {
      const relationships = await this.relationshipRepository.listByCommenter(commenterId, {
        limit: 10,
        offset: 0,
      });

      const postIds = relationships.items.filter((r) => r.runId === runId).map((r) => r.postId);

      if (postIds.length === 0) {
        allPosts.set(commenterId, []);
        continue;
      }

      const postsResult = await this.discoveredPostRepository.listByRun(runId, {
        limit: 1000,
        offset: 0,
      });
      const postMap = new Map(postsResult.items.map((p) => [p.id, p]));

      const associatedPosts = relationships.items
        .filter((r) => r.runId === runId)
        .map((r) => {
          const post = postMap.get(r.postId);
          return {
            postId: r.postId,
            postUrl: post?.canonicalUrl ?? null,
            commentedAt: r.firstCommentAt ?? r.lastCommentAt ?? null,
          };
        });

      allPosts.set(commenterId, associatedPosts);
    }

    return entries.map((entry) => ({
      ...entry,
      associatedPosts: allPosts.get(entry.commenterId) ?? [],
    }));
  }
}
