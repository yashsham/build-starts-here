import { Hono } from "hono";

import type { AppContainer } from "../container";
import type { AppBindings } from "../types/api";
import { getHealth, getReadiness, getDependencies } from "../controllers/health.controller";

export function healthRoutes(container: AppContainer): Hono<AppBindings> {
  const routes = new Hono<AppBindings>();

  // /api/v1/health - Overall application health
  // Returns 200 if healthy, 503 if unhealthy
  routes.get("/", (context) => getHealth(context, container));

  // /api/v1/health/ready - Readiness check
  // Returns 200 if application is ready to serve requests
  // Only critical dependencies (Supabase) affect readiness;
  // optional AI provider unavailability does NOT mark app as unavailable
  routes.get("/ready", (context) => getReadiness(context, container));

  // /api/v1/health/dependencies - Detailed dependency status
  // Provides granular health info for each dependency
  routes.get("/dependencies", (context) => getDependencies(context, container));

  return routes;
}
