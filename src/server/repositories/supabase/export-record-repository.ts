import type { ExportRecord, ExportRepository } from "../../domain/interfaces/repositories";
import type { Paginated, PaginationParams } from "../../domain/value-objects/pagination";
import { BaseRepository } from "./base-repository";
import { type DbExportRecord, type DbExportRecordInsert, toPaginated } from "../../domain/db-types";

export function exportRecordToDb(record: ExportRecord): DbExportRecordInsert {
  return {
    discovery_run_id: record.discoveryRunId,
    export_format: record.exportFormat,
    export_status: record.exportStatus,
    requested_by: record.requestedBy,
    metadata: record.metadata,
  };
}

export function dbToExportRecord(row: DbExportRecord): ExportRecord {
  return {
    id: row.id,
    discoveryRunId: row.discovery_run_id,
    exportFormat: row.export_format,
    exportStatus: row.export_status,
    requestedBy: row.requested_by,
    requestedAt: row.requested_at,
    completedAt: row.completed_at,
    metadata: row.metadata as Record<string, unknown>,
    errorSummary: row.error_summary as Record<string, unknown> | null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SupabaseExportRepository extends BaseRepository implements ExportRepository {
  async create(record: ExportRecord): Promise<ExportRecord> {
    const body: DbExportRecordInsert = exportRecordToDb(record);
    const { data } = await this.gateway.restWithMeta<DbExportRecord[]>("export_records", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body,
    });
    const row = data?.[0];
    if (!row) {
      throw new Error("Failed to create export record: no row returned.");
    }
    return dbToExportRecord(row);
  }

  async findById(id: string): Promise<ExportRecord | null> {
    const { data } = await this.gateway.restWithMeta<DbExportRecord[]>(
      `export_records?id=eq.${id}`,
    );
    const row = data?.[0];
    if (!row) return null;
    return dbToExportRecord(row);
  }

  async listByRun(runId: string, pagination: PaginationParams): Promise<Paginated<ExportRecord>> {
    const { data, headers } = await this.gateway.restWithMeta<DbExportRecord[]>("export_records", {
      query: {
        discovery_run_id: `eq.${runId}`,
        order: "requested_at.desc",
      },
      headers: { Range: this.rangeHeader(pagination) },
    });
    const items = (data ?? []).map((row) => dbToExportRecord(row));
    return toPaginated(items, this.totalFrom({ data, headers }), pagination);
  }

  async updateStatus(
    id: string,
    status: string,
    errorSummary: Record<string, unknown> | null,
  ): Promise<ExportRecord> {
    const { data } = await this.gateway.restWithMeta<DbExportRecord[]>(
      `export_records?id=eq.${id}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: { export_status: status, error_summary: errorSummary },
      },
    );
    const row = data?.[0];
    if (!row) {
      throw new Error(`Export record "${id}" not found`);
    }
    return dbToExportRecord(row);
  }
}
