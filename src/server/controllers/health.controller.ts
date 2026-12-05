import type { Context } from "hono";

import type { AppContainer } from "../container";
import type { AppBindings } from "../types/api";
import { describeConfig } from "../config/env";
import { buildMeta, successBody } from "../utils/response";

/**
 * Health endpoints.
 *
 * The actual dependency probing lives in `HealthService`; the controller only
 * shapes the HTTP response. `Clock.nowIso()` returns a string, and
 * `DependencyHealth` comes from the domain layer — the controller must not
 * redefine either of them.
 */

/**
 * GET /api/v1/health — overall application health.
 * Returns 200 when healthy or degraded, 503 when a required dependency failed.
 */
export async function getHealth(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const report = await container.health.check();
  const statusCode = report.status === "unhealthy" ? 503 : 200;

  return context.json(
    successBody(report, buildMeta(context.get("requestId"), container.clock.nowIso())),
    statusCode,
  );
}

/**
 * GET /api/v1/health/ready — readiness probe.
 *
 * Only required dependencies decide readiness. Optional providers (AI gateways,
 * embedding backends) may be unavailable without taking the service out of
 * rotation.
 */
export async function getReadiness(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const report = await container.health.check();
  const ready = report.checks.every((check) => !check.required || check.status !== "error");

  return context.json(
    successBody(
      {
        ready,
        status: report.status,
        requiredChecks: report.checks.filter((check) => check.required),
        timestamp: report.timestamp,
      },
      buildMeta(context.get("requestId"), container.clock.nowIso()),
    ),
    ready ? 200 : 503,
  );
}

/**
 * GET /api/v1/health/dependencies — granular dependency status.
 */
export async function getDependencies(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const report = await container.health.check();

  return context.json(
    successBody(
      {
        status: report.status,
        checks: report.checks,
        configuration: describeConfig(container.config),
        timestamp: report.timestamp,
      },
      buildMeta(context.get("requestId"), container.clock.nowIso()),
    ),
    200,
  );
}
