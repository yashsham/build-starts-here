import type { Context, MiddlewareHandler } from "hono";

import type { AppBindings } from "../types/api";
import { createRequestId, isValidRequestId } from "./request-id";

/**
 * Correlation ID and trace context management.
 *
 * Request IDs are reused from the existing `request-id` utility so there is a
 * single source of truth for their format and validation.
 */

/**
 * Returns the incoming request ID when it is valid, otherwise a new one.
 */
export function getOrCreateRequestId(context: Context<AppBindings>): string {
  const incoming = context.req.header("x-request-id");
  if (isValidRequestId(incoming)) return incoming;
  return createRequestId();
}

/**
 * Sets a trace ID for distributed tracing.
 */
export function setTraceId(context: Context<AppBindings>, traceId?: string): string {
  const id = traceId ?? createRequestId();
  context.set("traceId", id);
  context.header("x-trace-id", id);
  return id;
}

/**
 * Returns the trace ID currently bound to the context, if any.
 */
export function getTraceId(context: Context<AppBindings>): string | undefined {
  return context.get("traceId");
}

/**
 * Binds a discovery run ID so every pipeline stage can correlate on it.
 */
export function setDiscoveryRunId(context: Context<AppBindings>, runId: string): string {
  context.set("discoveryRunId", runId);
  return runId;
}

/**
 * Returns the discovery run ID bound to the context, if any.
 */
export function getDiscoveryRunId(context: Context<AppBindings>): string | undefined {
  return context.get("discoveryRunId");
}

/**
 * Initializes the trace context for each request and propagates the IDs back
 * to the client through response headers.
 */
export function tracingMiddleware(): MiddlewareHandler<AppBindings> {
  return async (context, next) => {
    const requestId = getOrCreateRequestId(context);
    context.set("requestId", requestId);

    const traceId = setTraceId(context, context.get("traceId"));
    context.set("discoveryRunId", undefined);

    await next();

    // Hono may have replaced the response, so re-apply the headers afterwards.
    context.header("x-request-id", requestId);
    context.header("x-trace-id", traceId);
  };
}
