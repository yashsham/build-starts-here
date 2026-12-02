/**
 * Framework-agnostic pagination contracts.
 *
 * Offset pagination is used for the foundation because every planned repository
 * can implement it with PostgREST `range()` without extra state. Cursor
 * pagination can be added later without changing the envelope shape.
 */
export interface PaginationParams {
  limit: number;
  offset: number;
}

export interface PaginationMeta {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface Paginated<T> {
  items: T[];
  pagination: PaginationMeta;
}
