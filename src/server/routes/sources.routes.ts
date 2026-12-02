import { Hono } from "hono";

import type { AppContainer } from "../container";
import { getSources } from "../controllers/sources.controller";
import type { AppBindings } from "../types/api";

export function sourcesRoutes(container: AppContainer): Hono<AppBindings> {
  const routes = new Hono<AppBindings>();
  routes.get("/", (context) => getSources(context, container));
  return routes;
}
