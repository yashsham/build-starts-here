import type { MiddlewareHandler } from "hono";

import type { AppBindings } from "../types/api";
import { TimeoutError } from "../utils/errors";

/**
 * Request-level deadline. This races the handler; it cannot forcibly cancel
 * arbitrary downstream work. Outbound adapters must also use abortable
 * timeouts (`withTimeout`) so sockets are released.
 */
export function requestTimeout(timeoutMs: number): MiddlewareHandler<AppBindings> {
  return async (_context, next) => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new TimeoutError("The request exceeded its time budget."));
      }, timeoutMs);
    });

    try {
      await Promise.race([next(), deadline]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };
}
