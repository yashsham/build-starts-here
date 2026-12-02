import { Hono } from "hono";

import type { AppContainer } from "./container";
import { handleError } from "./middleware/error-handler";
import { requestId } from "./middleware/request-id";
import { requestLogger } from "./middleware/request-logger";
import { requestTimeout } from "./middleware/request-timeout";
import { createAuthMiddleware, createOptionalAuthMiddleware } from "./middleware/auth";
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

  app.use("*", requestId());
  app.use("*", requestLogger(container.logger));
  app.use("*", requestTimeout(container.config.requestTimeoutMs));

  // Public routes - no authentication required
  app.route("/health", healthRoutes(container));
  app.route("/openapi.json", openApiRoutes());

  // Optional auth for sources (works with or without auth)
  const optionalAuth = createOptionalAuthMiddleware(container.config.supabase);
  app.use("/sources*", optionalAuth);
  app.route("/sources", sourcesRoutes(container));

  // Authenticated routes - require valid session
  const authMiddleware = createAuthMiddleware(container.config.supabase);
  app.use("/discovery*", authMiddleware);
  app.use("/acquisition*", authMiddleware);
  app.route("/discovery", discoveryRoutes(container));
  app.route("/acquisition", acquisitionRoutes(container));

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
