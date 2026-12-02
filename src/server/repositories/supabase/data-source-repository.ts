import type { DataSource } from "../../domain/entities";
import type { DataSourceRepository } from "../../domain/interfaces/repositories";
import type { Paginated, PaginationParams } from "../../domain/value-objects/pagination";
import { BaseRepository } from "./base-repository";
import { toDataSource, type DbDataSource, toPaginated } from "../../domain/db-types";

export class SupabaseDataSourceRepository extends BaseRepository implements DataSourceRepository {
  async list(pagination: PaginationParams): Promise<Paginated<DataSource>> {
    const { data, headers } = await this.gateway.restWithMeta<DbDataSource[]>("data_sources", {
      query: { order: "display_name.asc" },
      headers: { Range: this.rangeHeader(pagination) },
    });
    const items = (data ?? []).map((row) => toDataSource(row));
    return toPaginated(items, this.totalFrom({ data, headers }), pagination);
  }

  async findById(id: string): Promise<DataSource | null> {
    const { data } = await this.gateway.restWithMeta<DbDataSource[]>(`data_sources?id=eq.${id}`);
    const row = data?.[0];
    if (!row) return null;
    return toDataSource(row);
  }
}
