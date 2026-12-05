import type { MiddlewareHandler } from "hono";

import type { Logger } from "../domain/interfaces/services";
import type { AppBindings } from "../types/api";

/**
 * Logs successful requests only. When a handler throws, Hono records the error
 * on the context and the central error handler logs it; logging here as well
 * would double-count every failure.
 */
export function requestLogger(logger: Logger): MiddlewareHandler<AppBindings> {
  return async (context, next) => {
    const startedAt = Date.now();
    await next();

    if (context.error) return;

    const durationMs = Date.now() - startedAt;

    logger.info("http.request", {
      requestId: context.get("requestId") ?? "unknown",
      method: context.req.method,
      path: context.req.path,
      status: context.res.status,
      durationMs,
      duration: `${durationMs}ms`,
    });
  };
}
