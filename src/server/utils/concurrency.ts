/**
 * Bounded-concurrency map that preserves input order.
 *
 * Time:  O(n) mapper calls plus the slowest lane.
 * Space: O(n) for results, O(limit) in-flight promises.
 *
 * Rejections propagate through Promise.all. In-flight work is not cancelled;
 * callers should keep mapper functions idempotent or cooperative via signals.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("Concurrency limit must be a positive integer.");
  }

  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      const item = items[index] as T;
      results[index] = await mapper(item, index);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
