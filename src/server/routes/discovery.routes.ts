import { Hono } from "hono";

import type { AppContainer } from "../container";
import type { AppBindings } from "../types/api";
import {
  createDiscovery,
  getDiscovery,
  listDiscoveryPosts,
  listDiscoveryCommenters,
  getDiscoveryResults,
} from "../controllers/acquisition.controller";

export function discoveryRoutes(container: AppContainer): Hono<AppBindings> {
  const routes = new Hono<AppBindings>();

  routes.post("/", (context) => createDiscovery(context, container));
  routes.get("/:id", (context) => getDiscovery(context, container));
  routes.get("/:id/posts", (context) => listDiscoveryPosts(context, container));
  routes.get("/:id/commenters", (context) => listDiscoveryCommenters(context, container));
  routes.get("/:id/results", (context) => getDiscoveryResults(context));

  return routes;
}
