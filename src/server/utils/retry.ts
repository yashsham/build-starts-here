import { TimeoutError } from "./errors";

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitter?: boolean;
  shouldRetry?: (error: unknown, attempt: number) => boolean;
  sleep?: (delayMs: number) => Promise<void>;
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void;
}

function defaultSleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

/**
 * Exponential backoff with an optional +/-20% jitter.
 *
 * Time:  O(maxAttempts) plus the awaited operation time.
 * Space: O(1).
 *
 * Only idempotent operations should be retried. Callers must provide
 * `shouldRetry` when the operation is not safe to repeat.
 */
export async function retry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  if (!Number.isInteger(options.maxAttempts) || options.maxAttempts < 1) {
    throw new RangeError("maxAttempts must be a positive integer.");
  }
  if (options.baseDelayMs < 0 || options.maxDelayMs < 0) {
    throw new RangeError("Retry delays must be non-negative.");
  }

  const sleep = options.sleep ?? defaultSleep;
  const jitter = options.jitter ?? true;
  let lastError: unknown;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;

      if (attempt >= options.maxAttempts) break;
      if (options.shouldRetry && !options.shouldRetry(error, attempt)) break;

      const exponential = Math.min(options.maxDelayMs, options.baseDelayMs * 2 ** (attempt - 1));
      const jittered = jitter ? exponential * (0.8 + Math.random() * 0.4) : exponential;
      const delayMs = Math.max(0, Math.round(jittered));

      options.onRetry?.(error, attempt, delayMs);
      await sleep(delayMs);
    }
  }

  throw lastError;
}

/**
 * Races an abortable operation against a timer. Aborting the signal lets
 * fetch-based adapters cancel their request; it cannot cancel arbitrary work.
 *
 * Time: O(min(operation, timeout)). Space: O(1).
 */
export async function withTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  message = "The operation timed out.",
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError("timeoutMs must be a positive finite number.");
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Settle the race before aborting: an adapter that reacts to the abort by
      // resolving would otherwise win the race and mask the timeout.
      reject(new TimeoutError(message));
      controller.abort();
    }, timeoutMs);
  });

  try {
    return await Promise.race([operation(controller.signal), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
