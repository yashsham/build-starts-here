import type { CommenterProfile } from "../../domain/entities";
import type { CommenterProfileRepository } from "../../domain/interfaces/repositories";
import type { Paginated, PaginationParams } from "../../domain/value-objects/pagination";
import { BaseRepository } from "./base-repository";
import {
  toCommenterProfile,
  commenterProfileToDb,
  type DbCommenterProfile,
  type DbCommenterProfileUpsert,
  type DbPostCommenterRelationship,
  toPaginated,
} from "../../domain/db-types";

function nonNullFields(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined && value !== null) {
      out[key] = value;
    }
  }
  return out;
}

export class SupabaseCommenterProfileRepository
  extends BaseRepository
  implements CommenterProfileRepository
{
  /**
   * Upsert on (workspace_id, identity_key). Fields that are null in the
   * incoming profile are omitted so existing non-null facts are preserved
   * (fill-missing-only). Relationship rows are never touched.
   */
  async upsert(profile: CommenterProfile): Promise<CommenterProfile> {
    const base = commenterProfileToDb(profile);
    const body: DbCommenterProfileUpsert = {
      workspace_id: base.workspace_id,
      source_id: base.source_id,
      identity_key: base.identity_key,
      identity_kind: base.identity_kind,
      ...nonNullFields({
        canonical_profile_url: base.canonical_profile_url,
        full_name: base.full_name,
        headline: base.headline,
        job_title: base.job_title,
        organisation: base.organisation,
        location: base.location,
        profile_metadata: base.profile_metadata,
        provenance: base.provenance,
        last_enriched_at: base.last_enriched_at,
      }),
    };

    const { data } = await this.gateway.restWithMeta<DbCommenterProfile[]>("commenter_profiles", {
      method: "POST",
      query: { on_conflict: "workspace_id,identity_key" },
      headers: {
        Prefer: "resolution=merge-duplicates,return=representation",
      },
      body,
    });
    const row = data?.[0];
    if (!row) {
      throw new Error("Failed to upsert commenter profile: no row returned.");
    }
    return toCommenterProfile(row);
  }

  /**
   * Batch upserts by (workspace_id, identity_key). Existing non-null facts are
   * preserved (fill-missing-only). Relationship rows are never touched.
   * Returns persisted profiles in input order.
   */
  async upsertMany(profiles: readonly CommenterProfile[]): Promise<CommenterProfile[]> {
    if (profiles.length === 0) return [];

    const results: CommenterProfile[] = [];
    for (const profile of profiles) {
      results.push(await this.upsert(profile));
    }
    return results;
  }

  async findById(id: string): Promise<CommenterProfile | null> {
    const { data } = await this.gateway.restWithMeta<DbCommenterProfile[]>(
      `commenter_profiles?id=eq.${id}`,
    );
    const row = data?.[0];
    if (!row) return null;
    return toCommenterProfile(row);
  }

  /**
   * Commenters belonging to a run are discovered through the
   * post_commenter_relationships join, so profiles are resolved via their
   * relationship rows for that run.
   */
  async findByRun(
    runId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<CommenterProfile>> {
    const { data: relData } = await this.gateway.restWithMeta<DbPostCommenterRelationship[]>(
      "post_commenter_relationships",
      {
        query: {
          discovery_run_id: `eq.${runId}`,
          select: "commenter_id",
        },
      },
    );
    const commenterIds = [...new Set((relData ?? []).map((r) => r.commenter_id))];

    if (commenterIds.length === 0) {
      return toPaginated([], 0, pagination);
    }

    const { data, headers } = await this.gateway.restWithMeta<DbCommenterProfile[]>(
      "commenter_profiles",
      {
        query: {
          id: `in.(${commenterIds.join(",")})`,
          order: "last_seen_at.desc,created_at.desc",
        },
        headers: { Range: this.rangeHeader(pagination) },
      },
    );
    const items = (data ?? []).map((row) => toCommenterProfile(row));
    return toPaginated(items, this.totalFrom({ data, headers }), pagination);
  }
}
