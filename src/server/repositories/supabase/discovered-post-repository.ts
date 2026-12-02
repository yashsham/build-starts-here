import type { DiscoveredPost } from "../../domain/entities";
import type { DiscoveredPostRepository } from "../../domain/interfaces/repositories";
import type { Paginated, PaginationParams } from "../../domain/value-objects/pagination";
import { BaseRepository } from "./base-repository";
import {
  toDiscoveredPost,
  discoveredPostToDb,
  type DbDiscoveredPost,
  type DbDiscoveredPostInsert,
  parseContentRange,
  toPaginated,
} from "../../domain/db-types";

export class SupabaseDiscoveredPostRepository
  extends BaseRepository
  implements DiscoveredPostRepository
{
  /**
   * Batch upsert posts within a run. Conflicts on (run_id, provider_post_key)
   * are merged so re-running discovery never duplicates a post row.
   * provider_post_key is a generated column (coalesce of external_post_id /
   * post_url), so the insert body omits it and targets the unique constraint.
   */
  async upsertMany(posts: readonly DiscoveredPost[]): Promise<void> {
    if (posts.length === 0) return;

    const bodies = posts.map((post) => discoveredPostToDb(post));

    await this.gateway.rest<DbDiscoveredPostInsert[]>("discovered_posts", {
      method: "POST",
      query: { on_conflict: "run_id,provider_post_key" },
      headers: {
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: bodies,
    });
  }

  async listByRun(runId: string, pagination: PaginationParams): Promise<Paginated<DiscoveredPost>> {
    const { data, headers } = await this.gateway.restWithMeta<DbDiscoveredPost[]>(
      "discovered_posts",
      {
        query: {
          run_id: `eq.${runId}`,
          order: "published_at.desc,created_at.desc",
        },
        headers: { Range: this.rangeHeader(pagination) },
      },
    );
    const items = (data ?? []).map((row) => toDiscoveredPost(row));
    return toPaginated(items, this.totalFrom({ data, headers }), pagination);
  }

  async countByRun(runId: string): Promise<number> {
    // PostgREST count via the `count` header on a lightweight select.
    const { headers } = await this.gateway.restWithMeta<DbDiscoveredPost[]>(
      `discovered_posts?select=id&run_id=eq.${runId}`,
      {
        headers: { Prefer: "count=exact" },
      },
    );
    return parseContentRange(headers.get("content-range"));
  }
}
