import type { Context } from "hono";

import type { AppBindings } from "../types/api";
import { JsonLogger } from "./logger";

/**
 * Structured logging helpers for the pipeline and AI layers.
 *
 * These helpers sit on top of `JsonLogger` so every entry is emitted as one
 * JSON line with a stable `event` name. Nothing sensitive is ever logged:
 * only identifiers, counts, durations and error messages.
 */

const logger = new JsonLogger({ service: "edxso-api" });

export const LOG_LEVELS = {
  DEBUG: "debug",
  INFO: "info",
  WARN: "warn",
  ERROR: "error",
} as const;

export type LogLevel = (typeof LOG_LEVELS)[keyof typeof LOG_LEVELS];

function errorFields(error?: Error | null): Record<string, unknown> {
  if (!error) return {};
  return { errorMessage: error.message, errorName: error.name };
}

/**
 * Logs a discovery pipeline stage transition.
 *
 * @param runId - Discovery run ID
 * @param stage - Stage name (e.g. "post_discovery", "commenter_extraction")
 * @param status - Execution status
 * @param durationMs - Duration in milliseconds
 * @param error - Optional error when the stage failed
 * @param metadata - Optional additional, non-sensitive metadata
 */
export function logDiscoveryStage(
  runId: string,
  stage: string,
  status: "started" | "completed" | "failed" | "partial",
  durationMs: number,
  error?: Error | null,
  metadata?: Record<string, unknown>,
): void {
  const fields = {
    runId,
    stage,
    status,
    durationMs,
    duration: `${durationMs}ms`,
    ...(metadata ?? {}),
    ...errorFields(error),
  };

  if (status === "failed") {
    logger.error("discovery.stage", fields);
    return;
  }
  if (status === "partial") {
    logger.warn("discovery.stage", fields);
    return;
  }
  logger.info("discovery.stage", fields);
}

/**
 * Logs an AI/provider operation with token and latency tracking.
 */
export function logAiOperation(
  provider: string,
  model: string,
  operation: string,
  durationMs: number,
  inputTokenCount: number,
  outputTokenCount: number,
  success: boolean,
  error?: Error | null,
  metadata?: Record<string, unknown>,
): void {
  const fields = {
    provider,
    model,
    operation,
    durationMs,
    duration: `${durationMs}ms`,
    inputTokens: inputTokenCount,
    outputTokens: outputTokenCount,
    totalTokens: inputTokenCount + outputTokenCount,
    ...(metadata ?? {}),
    ...errorFields(error),
  };

  if (success) {
    logger.info("ai.operation", fields);
    return;
  }
  logger.error("ai.operation", fields);
}

/**
 * Logs an export operation with scope, format and record count.
 */
export function logExportOperation(
  runId: string,
  format: string,
  scope: string,
  durationMs: number,
  recordCount: number,
  success: boolean,
  metadata?: Record<string, unknown>,
): void {
  const fields = {
    runId,
    format,
    scope,
    recordCount,
    durationMs,
    duration: `${durationMs}ms`,
    ...(metadata ?? {}),
  };

  if (success) {
    logger.info("export.operation", fields);
    return;
  }
  logger.error("export.operation", fields);
}

/**
 * Logs a database operation with latency and success tracking.
 */
export function logDatabaseOperation(
  operation: string,
  durationMs: number,
  success: boolean,
  error?: Error | null,
  metadata?: Record<string, unknown>,
): void {
  const fields = {
    operation,
    success,
    durationMs,
    duration: `${durationMs}ms`,
    ...(metadata ?? {}),
    ...errorFields(error),
  };

  if (success) {
    logger.info("db.operation", fields);
    return;
  }
  logger.error("db.operation", fields);
}

/**
 * Logs a security-relevant event without exposing sensitive data.
 */
export function logSecurityEvent(
  event: string,
  context: Context<AppBindings>,
  details?: Record<string, unknown>,
): void {
  logger.warn("security.event", {
    event,
    requestId: context.get("requestId") ?? "unknown",
    ...(details ?? {}),
  });
}
