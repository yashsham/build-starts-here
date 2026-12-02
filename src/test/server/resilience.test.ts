// @vitest-environment node

import { describe, expect, it } from "vitest";

import { mapWithConcurrency } from "@/server/utils/concurrency";
import { TimeoutError } from "@/server/utils/errors";
import { retry, withTimeout } from "@/server/utils/retry";

function noSleep(): (delayMs: number) => Promise<void> {
  return async () => {};
}

describe("retry", () => {
  it("returns the first successful result without sleeping", async () => {
    let attempts = 0;
    const result = await retry(
      async () => {
        attempts += 1;
        return "ok";
      },
      { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 100 },
    );

    expect(result).toBe("ok");
    expect(attempts).toBe(1);
  });

  it("retries transient failures with bounded exponential backoff", async () => {
    const delays: number[] = [];
    let attempts = 0;

    const result = await retry(
      async (attempt) => {
        attempts += 1;
        if (attempt < 3) throw new Error("transient");
        return attempt;
      },
      {
        maxAttempts: 3,
        baseDelayMs: 100,
        maxDelayMs: 150,
        jitter: false,
        sleep: async (delayMs) => {
          delays.push(delayMs);
        },
      },
    );

    expect(result).toBe(3);
    expect(attempts).toBe(3);
    expect(delays).toEqual([100, 150]);
  });

  it("stops early when shouldRetry says no", async () => {
    let attempts = 0;
    await expect(
      retry(
        async () => {
          attempts += 1;
          throw new Error("fatal");
        },
        {
          maxAttempts: 5,
          baseDelayMs: 1,
          maxDelayMs: 2,
          shouldRetry: () => false,
          sleep: noSleep(),
        },
      ),
    ).rejects.toThrow("fatal");

    expect(attempts).toBe(1);
  });

  it("rethrows the last error after exhausting attempts", async () => {
    let attempts = 0;
    await expect(
      retry(
        async () => {
          attempts += 1;
          throw new Error(`failure ${attempts}`);
        },
        {
          maxAttempts: 2,
          baseDelayMs: 0,
          maxDelayMs: 0,
          sleep: noSleep(),
        },
      ),
    ).rejects.toThrow("failure 2");

    expect(attempts).toBe(2);
  });

  it("rejects invalid options", async () => {
    await expect(
      retry(async () => 1, { maxAttempts: 0, baseDelayMs: 1, maxDelayMs: 1 }),
    ).rejects.toThrow(RangeError);
  });
});

describe("withTimeout", () => {
  it("resolves fast operations", async () => {
    await expect(withTimeout(async () => "done", 50)).resolves.toBe("done");
  });

  it("aborts and rejects with TimeoutError", async () => {
    let aborted = false;

    await expect(
      withTimeout(
        (signal) =>
          new Promise((resolve) => {
            signal.addEventListener("abort", () => {
              aborted = true;
              resolve("late");
            });
          }),
        10,
        "too slow",
      ),
    ).rejects.toBeInstanceOf(TimeoutError);

    expect(aborted).toBe(true);
  });

  it("propagates the operation error", async () => {
    await expect(
      withTimeout(async () => {
        throw new Error("boom");
      }, 50),
    ).rejects.toThrow("boom");
  });
});

describe("mapWithConcurrency", () => {
  it("preserves input order", async () => {
    const result = await mapWithConcurrency([1, 2, 3, 4], 2, async (item) => item * 2);
    expect(result).toEqual([2, 4, 6, 8]);
  });

  it("never exceeds the concurrency limit", async () => {
    let inFlight = 0;
    let peak = 0;

    await mapWithConcurrency(
      Array.from({ length: 12 }, (_, index) => index),
      3,
      async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 1));
        inFlight -= 1;
        return true;
      },
    );

    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
  });

  it("handles empty input and invalid limits", async () => {
    await expect(mapWithConcurrency([], 4, async () => 1)).resolves.toEqual([]);
    await expect(mapWithConcurrency([1], 0, async () => 1)).rejects.toThrow(RangeError);
  });

  it("propagates the first rejection", async () => {
    await expect(
      mapWithConcurrency([1, 2, 3], 2, async (item) => {
        if (item === 2) throw new Error("lane failed");
        return item;
      }),
    ).rejects.toThrow("lane failed");
  });
});
