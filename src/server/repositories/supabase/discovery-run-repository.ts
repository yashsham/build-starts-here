import type { DiscoveryRun } from "../../domain/entities";
import type { DiscoveryRunRepository } from "../../domain/interfaces/repositories";
import type { Paginated, PaginationParams } from "../../domain/value-objects/pagination";
import { BaseRepository } from "./base-repository";
import {
  toDiscoveryRun,
  discoveryRunToDb,
  type DbDiscoveryRun,
  type DbDiscoveryRunInsert,
  toPaginated,
} from "../../domain/db-types";

export class SupabaseDiscoveryRunRepository
  extends BaseRepository
  implements DiscoveryRunRepository
{
  async create(run: DiscoveryRun): Promise<DiscoveryRun> {
    const body: DbDiscoveryRunInsert = discoveryRunToDb(run);
    const { data } = await this.gateway.restWithMeta<DbDiscoveryRun[]>("discovery_runs", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body,
    });
    const row = data?.[0];
    if (!row) {
      throw new Error("Failed to create discovery run: no row returned.");
    }
    return toDiscoveryRun(row);
  }

  async save(run: DiscoveryRun): Promise<DiscoveryRun> {
    const body: DbDiscoveryRunInsert = discoveryRunToDb(run);
    const { data } = await this.gateway.restWithMeta<DbDiscoveryRun[]>(
      `discovery_runs?id=eq.${run.id}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body,
      },
    );
    const row = data?.[0];
    if (!row) {
      return this.notFound(run.id, "DiscoveryRun");
    }
    return toDiscoveryRun(row);
  }

  async findById(id: string): Promise<DiscoveryRun | null> {
    const { data } = await this.gateway.restWithMeta<DbDiscoveryRun[]>(
      `discovery_runs?id=eq.${id}`,
    );
    const row = data?.[0];
    if (!row) return null;
    return toDiscoveryRun(row);
  }

  async listByWorkspace(
    workspaceId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<DiscoveryRun>> {
    const { data, headers } = await this.gateway.restWithMeta<DbDiscoveryRun[]>("discovery_runs", {
      query: {
        workspace_id: `eq.${workspaceId}`,
        order: "created_at.desc",
      },
      headers: { Range: this.rangeHeader(pagination) },
    });
    const items = (data ?? []).map((row) => toDiscoveryRun(row));
    return toPaginated(items, this.totalFrom({ data, headers }), pagination);
  }
}
