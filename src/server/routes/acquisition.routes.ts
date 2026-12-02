import { Hono } from "hono";

import type { AppContainer } from "../container";
import type { AppBindings } from "../types/api";
import {
  createDiscovery,
  getDiscovery,
  listDiscoveryPosts,
  listDiscoveryCommenters,
  getDiscoveryResults,
  importDataset,
  validateManualUrls,
  verifyProviders,
} from "../controllers/acquisition.controller";

export function acquisitionRoutes(container: AppContainer): Hono<AppBindings> {
  const routes = new Hono<AppBindings>();

  // Discovery run lifecycle
  routes.post("/discovery", (context) => createDiscovery(context, container));
  routes.get("/discovery/:id", (context) => getDiscovery(context, container));
  routes.get("/discovery/:id/posts", (context) => listDiscoveryPosts(context, container));
  routes.get("/discovery/:id/commenters", (context) => listDiscoveryCommenters(context, container));
  routes.get("/discovery/:id/results", (context) => getDiscoveryResults(context));

  // Import
  routes.post("/import", (context) => importDataset(context, container));

  // Manual URL validation
  routes.post("/urls/validate", (context) => validateManualUrls(context));

  // Provider verification
  routes.post("/providers/verify", (context) => verifyProviders(context, container));

  return routes;
}
