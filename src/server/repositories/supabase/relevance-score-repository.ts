import type { RelevanceScore } from "../../domain/entities";
import type { RelevanceScoreRepository } from "../../domain/interfaces/repositories";
import type { Paginated, PaginationParams } from "../../domain/value-objects/pagination";
import { BaseRepository } from "./base-repository";
import {
  toRelevanceScore,
  relevanceScoreToDb,
  type DbRelevanceScore,
  type DbRelevanceScoreInsert,
  toPaginated,
} from "../../domain/db-types";

export class SupabaseRelevanceScoreRepository
  extends BaseRepository
  implements RelevanceScoreRepository
{
  async save(score: RelevanceScore): Promise<RelevanceScore> {
    const body: DbRelevanceScoreInsert = relevanceScoreToDb(score);
    const { data } = await this.gateway.restWithMeta<DbRelevanceScore[]>("relevance_scores", {
      method: "POST",
      query: { on_conflict: "discovery_run_id,commenter_id" },
      headers: {
        Prefer: "resolution=merge-duplicates,return=representation",
      },
      body,
    });
    const row = data?.[0];
    if (!row) {
      throw new Error("Failed to save relevance score: no row returned.");
    }
    return toRelevanceScore(row);
  }

  async listByRun(runId: string, pagination: PaginationParams): Promise<Paginated<RelevanceScore>> {
    const { data, headers } = await this.gateway.restWithMeta<DbRelevanceScore[]>(
      "relevance_scores",
      {
        query: {
          discovery_run_id: `eq.${runId}`,
          order: "overall_score desc,created_at.desc",
        },
        headers: { Range: this.rangeHeader(pagination) },
      },
    );
    const items = (data ?? []).map((row) => toRelevanceScore(row));
    return toPaginated(items, this.totalFrom({ data, headers }), pagination);
  }

  async findByRunAndCommenter(runId: string, commenterId: string): Promise<RelevanceScore | null> {
    const { data } = await this.gateway.restWithMeta<DbRelevanceScore[]>("relevance_scores", {
      query: {
        discovery_run_id: `eq.${runId}`,
        commenter_id: `eq.${commenterId}`,
      },
    });
    const row = data?.[0];
    if (!row) return null;
    return toRelevanceScore(row);
  }
}
