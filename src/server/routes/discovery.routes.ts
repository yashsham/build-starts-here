import { Hono } from "hono";

import type { AppContainer } from "../container";
import type { AppBindings } from "../types/api";
import {
  createDiscovery,
  extractCommenters,
  getDiscovery,
  getDiscoveryCommenter,
  listDiscoveryPosts,
  listDiscoveryCommenters,
  getDiscoveryResults,
  analyseProfiles,
  getAnalysis,
} from "../controllers/discovery.controller";

export function discoveryRoutes(container: AppContainer): Hono<AppBindings> {
  const routes = new Hono<AppBindings>();

  routes.post("/", (context) => createDiscovery(context, container));
  routes.get("/:id", (context) => getDiscovery(context, container));
  routes.get("/:id/posts", (context) => listDiscoveryPosts(context, container));
  routes.get("/:id/commenters", (context) => listDiscoveryCommenters(context, container));
  routes.get("/:id/commenters/:profileId", (context) => getDiscoveryCommenter(context, container));
  routes.post("/:id/commenters/extract", (context) => extractCommenters(context, container));
  routes.post("/:id/analyse", (context) => analyseProfiles(context, container));
  routes.get("/:id/analysis", (context) => getAnalysis(context, container));
  routes.get("/:id/results", (context) => getDiscoveryResults(context));

  return routes;
}
