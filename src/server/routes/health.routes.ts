import { Hono } from "hono";

import type { AppContainer } from "../container";
import { getHealth } from "../controllers/health.controller";
import type { AppBindings } from "../types/api";

export function healthRoutes(container: AppContainer): Hono<AppBindings> {
  const routes = new Hono<AppBindings>();
  routes.get("/", (context) => getHealth(context, container));
  return routes;
}
