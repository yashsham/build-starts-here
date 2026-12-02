import type { Paginated, PaginationParams } from "../domain/value-objects/pagination";

/**
 * Slices an in-memory collection.
 *
 * Time:  O(limit) for the slice after O(1) length lookup.
 * Space: O(limit) for the returned page.
 *
 * Database repositories should translate the same parameters to
 * PostgREST `range(offset, offset + limit - 1)` and return the exact total.
 */
export function paginate<T>(items: readonly T[], params: PaginationParams): Paginated<T> {
  if (!Number.isInteger(params.limit) || params.limit < 1) {
    throw new RangeError("Pagination limit must be a positive integer.");
  }
  if (!Number.isInteger(params.offset) || params.offset < 0) {
    throw new RangeError("Pagination offset must be a non-negative integer.");
  }

  const total = items.length;
  const pageItems = items.slice(params.offset, params.offset + params.limit);
  const consumed = params.offset + pageItems.length;
  const hasMore = consumed < total;

  return {
    items: pageItems,
    pagination: {
      limit: params.limit,
      offset: params.offset,
      total,
      hasMore,
      nextOffset: hasMore ? consumed : null,
    },
  };
}
