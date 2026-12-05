import { Hono } from "hono";
import type { AppContainer } from "./container";
import { handleError } from "./middleware/error-handler";
import { requestId } from "./middleware/request-id";
import { requestLogger } from "./middleware/request-logger";
import { requestTimeout } from "./middleware/request-timeout";
import { tracingMiddleware } from "./utils/tracing";
import { createAuthMiddleware, createOptionalAuthMiddleware } from "./middleware/auth";
import { cors } from "./middleware/cors";
import { discoveryRoutes } from "./routes/discovery.routes";
import { healthRoutes } from "./routes/health.routes";
import { openApiRoutes } from "./routes/openapi.routes";
import { sourcesRoutes } from "./routes/sources.routes";
import { acquisitionRoutes } from "./routes/acquisition.routes";
import type { AppBindings } from "./types/api";
import { errorBody } from "./utils/response";

/**
 * API composition. The TanStack Start SSR handler and this Hono app share the
 * same Worker but are mounted at different paths (API vs. HTML).
 */
export function createApiApp(container: AppContainer): Hono<AppBindings> {
  const app = new Hono<AppBindings>().basePath("/api/v1");

  // === Observability Middleware ===

  // CORS: the browser app may be hosted on Cloudflare Pages while the API runs
  // on a Worker, so the two origins differ. Runs before every other
  // middleware so preflight requests are answered immediately.
  app.use("*", cors({ origins: container.config.corsOrigins }));

  // Request ID: generates or extracts correlation ID; propagates via x-request-id header
  app.use("*", requestId());

  // Trace ID: for distributed tracing across service boundaries; propagates via x-trace-id header
  app.use("*", tracingMiddleware());

  // Request logger: structured JSON logs with consistent fields
  app.use("*", requestLogger(container.logger));

  // Request timeout: prevent hanging requests
  app.use("*", requestTimeout(container.config.requestTimeoutMs));

  // === Public routes - no authentication required ===
  app.route("/health", healthRoutes(container));
  app.route("/openapi.json", openApiRoutes());

  // Optional auth for sources (works with or without auth)
  const optionalAuth = createOptionalAuthMiddleware(container.config.supabase, {
    ...(container.config.skipJwtVerification === undefined
      ? {}
      : { skipJwtVerification: container.config.skipJwtVerification }),
  });
  app.use("/sources*", optionalAuth);
  app.route("/sources", sourcesRoutes(container));

  // === Authenticated routes - require valid session ===
  const authMiddleware = createAuthMiddleware(container.config.supabase, {
    ...(container.config.skipJwtVerification === undefined
      ? {}
      : { skipJwtVerification: container.config.skipJwtVerification }),
  });
  app.use("/discovery*", authMiddleware);
  app.use("/acquisition*", authMiddleware);
  app.route("/discovery", discoveryRoutes(container));
  app.route("/acquisition", acquisitionRoutes(container));

  // === Health check endpoints ===
  // /api/v1/health - Overall application health (200 healthy, 503 unhealthy)
  // /api/v1/health/ready - Readiness check (critical deps only; optional AI provider
  //   unavailability does NOT mark app as unavailable)
  // /api/v1/health/dependencies - Detailed dependency status

  app.notFound((context) =>
    context.json(
      errorBody(
        "NOT_FOUND",
        "API route not found.",
        context.get("requestId") ?? "unknown",
        container.clock.nowIso(),
      ),
      404,
    ),
  );

  app.onError((error, context) =>
    handleError(error, context, container.logger, container.clock.nowIso()),
  );

  return app;
}
