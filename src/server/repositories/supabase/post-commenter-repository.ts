import type { PostCommenterRelationship } from "../../domain/entities";
import type { PostCommenterRelationshipRepository } from "../../domain/interfaces/repositories";
import type { Paginated, PaginationParams } from "../../domain/value-objects/pagination";
import { BaseRepository } from "./base-repository";
import {
  toRelationship,
  relationshipToDb,
  type DbPostCommenterRelationship,
  type DbRelationshipInsert,
  toPaginated,
} from "../../domain/db-types";

export class SupabasePostCommenterRelationshipRepository
  extends BaseRepository
  implements PostCommenterRelationshipRepository
{
  /**
   * Idempotent on (post_id, commenter_id). Existing links are never updated
   * or deleted; only genuinely new links are inserted. Returns inserted and
   * skipped counts so callers can report deduplication.
   */
  async createManyIfAbsent(
    relationships: readonly PostCommenterRelationship[],
  ): Promise<{ inserted: number; skipped: number }> {
    if (relationships.length === 0) return { inserted: 0, skipped: 0 };

    const pairs = relationships.map((r) => ({
      post_id: r.postId,
      commenter_id: r.commenterId,
    }));

    const existing = await this.existingPairs(pairs);
    const toInsert = relationships.filter((r) => !existing.has(`${r.postId}|${r.commenterId}`));

    if (toInsert.length > 0) {
      const bodies = toInsert.map((r) => relationshipToDb(r));
      await this.gateway.rest<DbRelationshipInsert[]>("post_commenter_relationships", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: bodies,
      });
    }

    return {
      inserted: toInsert.length,
      skipped: relationships.length - toInsert.length,
    };
  }

  private async existingPairs(
    pairs: readonly { post_id: string; commenter_id: string }[],
  ): Promise<Set<string>> {
    const postIds = [...new Set(pairs.map((p) => p.post_id))];
    const { data } = await this.gateway.restWithMeta<DbPostCommenterRelationship[]>(
      "post_commenter_relationships",
      {
        query: {
          post_id: `in.(${postIds.join(",")})`,
          select: "post_id,commenter_id",
        },
      },
    );
    const set = new Set<string>();
    for (const row of data ?? []) {
      set.add(`${row.post_id}|${row.commenter_id}`);
    }
    return set;
  }

  async listByRun(
    runId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<PostCommenterRelationship>> {
    return this.listFiltered(
      { discovery_run_id: `eq.${runId}` },
      "discovery_run_id,created_at.desc",
      pagination,
    );
  }

  async listByPost(
    postId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<PostCommenterRelationship>> {
    return this.listFiltered(
      { post_id: `eq.${postId}` },
      "commenter_id,created_at.desc",
      pagination,
    );
  }

  async listByCommenter(
    commenterId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<PostCommenterRelationship>> {
    return this.listFiltered(
      { commenter_id: `eq.${commenterId}` },
      "discovery_run_id,created_at.desc",
      pagination,
    );
  }

  private async listFiltered(
    filters: Record<string, string>,
    order: string,
    pagination: PaginationParams,
  ): Promise<Paginated<PostCommenterRelationship>> {
    const { data, headers } = await this.gateway.restWithMeta<DbPostCommenterRelationship[]>(
      "post_commenter_relationships",
      {
        query: { ...filters, order },
        headers: { Range: this.rangeHeader(pagination) },
      },
    );
    const items = (data ?? []).map((row) => toRelationship(row));
    return toPaginated(items, this.totalFrom({ data, headers }), pagination);
  }
}
