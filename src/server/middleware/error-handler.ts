import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ZodError } from "zod";

import type { Logger } from "../domain/interfaces/services";
import type { AppBindings } from "../types/api";
import { AppError, isAppError } from "../utils/errors";
import { errorBody } from "../utils/response";

interface ErrorDescriptor {
  status: number;
  code: string;
  message: string;
  details: { path: string; message: string }[];
  logLevel: "warn" | "error";
}

function describeError(error: unknown): ErrorDescriptor {
  if (isAppError(error)) {
    return {
      status: error.status,
      code: error.code,
      message: error.expose ? error.message : "An unexpected server error occurred.",
      details: error.expose ? error.details : [],
      // 501 is a deliberate contract response, not a server fault.
      logLevel: error.status >= 500 && error.status !== 501 ? "error" : "warn",
    };
  }

  if (error instanceof ZodError) {
    return {
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Request validation failed.",
      details: error.issues.map((issue) => ({
        path: issue.path.length > 0 ? issue.path.join(".") : "request",
        message: issue.message,
      })),
      logLevel: "warn",
    };
  }

  if (error instanceof HTTPException) {
    return {
      status: error.status,
      code: error.status === 404 ? "NOT_FOUND" : `HTTP_${error.status}`,
      message: error.message || "Request failed.",
      details: [],
      logLevel: error.status >= 500 ? "error" : "warn",
    };
  }

  return {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "An unexpected server error occurred.",
    details: [],
    logLevel: "error",
  };
}

/**
 * Central error handler. It converts known errors into the stable error
 * envelope, hides 5xx details from clients, and logs one redacted line with the
 * correlation ID.
 */
export function handleError(
  error: unknown,
  context: Context<AppBindings>,
  logger: Logger,
  timestamp: string,
): Response {
  const descriptor = describeError(error);
  const requestId = context.get("requestId") ?? "unknown";
  const includeStack = descriptor.logLevel === "error";

  const logFields = {
    requestId,
    method: context.req.method,
    path: context.req.path,
    status: descriptor.status,
    code: descriptor.code,
    errorName: error instanceof Error ? error.name : typeof error,
    errorMessage: error instanceof Error ? error.message : String(error),
    stack: includeStack && error instanceof Error ? (error.stack ?? null) : null,
  };

  if (descriptor.logLevel === "error") {
    logger.error("http.error", logFields);
  } else {
    logger.warn("http.error", logFields);
  }

  context.header("x-request-id", requestId);
  context.header("cache-control", "no-store");

  return context.json(
    errorBody(descriptor.code, descriptor.message, requestId, timestamp, descriptor.details),
    descriptor.status as ContentfulStatusCode,
  );
}

export function isKnownAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
