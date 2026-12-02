import type { SupabaseGateway, GatewayResponse } from "../../domain/interfaces/services";
import type { PaginationParams } from "../../domain/value-objects/pagination";
import { NotFoundError } from "../../utils/errors";
import { parseContentRange, rangeParams, toPaginated } from "../../domain/db-types";

/**
 * Shared helpers for Supabase/PostgREST-backed repositories.
 *
 * PostgREST pagination uses the `Range` request header and returns
 * `Content-Range` in the response (e.g. `0-9/100`). Filters use query params
 * like `?column=eq.value`, ordering uses `?order=column.desc`.
 */
export abstract class BaseRepository {
  constructor(protected readonly gateway: SupabaseGateway) {}
  /** Build a `Range: items=start-end` header for PostgREST. */
  protected rangeHeader(params: PaginationParams): string {
    const { offset, limit } = rangeParams(params);
    const start = offset;
    const end = offset + limit - 1;
    return `items=${start}-${end}`;
  }

  /** Read an exact total from a PostgREST `Content-Range` response header. */
  protected totalFrom(response: GatewayResponse<unknown>): number {
    return parseContentRange(response.headers.get("content-range"));
  }

  /** Build filter query params from a record, skipping null/undefined values. */
  protected eqFilters(filters: Record<string, unknown>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(filters)) {
      if (value === undefined || value === null) continue;
      out[key] = `eq.${String(value)}`;
    }
    return out;
  }

  protected notFound(id: string, kind: string): never {
    throw new NotFoundError(`${kind} "${id}" not found`);
  }
}
