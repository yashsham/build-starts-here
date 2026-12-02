import type { ProfileAnalysis } from "../../domain/entities";
import type { ProfileAnalysisRepository } from "../../domain/interfaces/repositories";
import type { Paginated, PaginationParams } from "../../domain/value-objects/pagination";
import { BaseRepository } from "./base-repository";
import {
  toProfileAnalysis,
  profileAnalysisToDb,
  type DbProfileAnalysis,
  type DbProfileAnalysisInsert,
  toPaginated,
} from "../../domain/db-types";

export class SupabaseProfileAnalysisRepository
  extends BaseRepository
  implements ProfileAnalysisRepository
{
  async save(analysis: ProfileAnalysis): Promise<ProfileAnalysis> {
    const body: DbProfileAnalysisInsert = profileAnalysisToDb(analysis);
    const { data } = await this.gateway.restWithMeta<DbProfileAnalysis[]>("profile_analyses", {
      method: "POST",
      query: { on_conflict: "discovery_run_id,commenter_id" },
      headers: {
        Prefer: "resolution=merge-duplicates,return=representation",
      },
      body,
    });
    const row = data?.[0];
    if (!row) {
      throw new Error("Failed to save profile analysis: no row returned.");
    }
    return toProfileAnalysis(row);
  }

  async listByRun(
    runId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<ProfileAnalysis>> {
    const { data, headers } = await this.gateway.restWithMeta<DbProfileAnalysis[]>(
      "profile_analyses",
      {
        query: {
          discovery_run_id: `eq.${runId}`,
          order: "created_at.desc",
        },
        headers: { Range: this.rangeHeader(pagination) },
      },
    );
    const items = (data ?? []).map((row) => toProfileAnalysis(row));
    return toPaginated(items, this.totalFrom({ data, headers }), pagination);
  }

  async findByRunAndCommenter(runId: string, commenterId: string): Promise<ProfileAnalysis | null> {
    const { data } = await this.gateway.restWithMeta<DbProfileAnalysis[]>("profile_analyses", {
      query: {
        discovery_run_id: `eq.${runId}`,
        commenter_id: `eq.${commenterId}`,
      },
    });
    const row = data?.[0];
    if (!row) return null;
    return toProfileAnalysis(row);
  }
}
