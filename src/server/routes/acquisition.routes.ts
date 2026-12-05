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
  getRankings,
  analyseProfiles,
  getAnalysis,
  evaluateSemanticSimilarity,
  getSemanticEvaluation,
  importDataset,
  validateManualUrls,
  verifyProviders,
  createExport,
  getExport,
  downloadExport,
} from "../controllers/acquisition.controller";

export function acquisitionRoutes(container: AppContainer): Hono<AppBindings> {
  const routes = new Hono<AppBindings>();

  // Discovery run lifecycle
  routes.post("/discovery", (context) => createDiscovery(context, container));
  routes.get("/discovery/:id", (context) => getDiscovery(context, container));
  routes.get("/discovery/:id/posts", (context) => listDiscoveryPosts(context, container));
  routes.get("/discovery/:id/commenters", (context) => listDiscoveryCommenters(context, container));
  routes.get("/discovery/:id/commenters/:profileId", (context) =>
    getDiscoveryCommenter(context, container),
  );
  routes.post("/discovery/:id/commenters/extract", (context) =>
    extractCommenters(context, container),
  );
  routes.post("/discovery/:id/analyse", (context) => analyseProfiles(context, container));
  routes.post("/discovery/:id/semantic-evaluate", (context) =>
    evaluateSemanticSimilarity(context, container),
  );
  routes.get("/discovery/:id/semantic-evaluation", (context) =>
    getSemanticEvaluation(context, container),
  );
  routes.get("/discovery/:id/analysis", (context) => getAnalysis(context, container));
  routes.get("/discovery/:id/results", (context) => getDiscoveryResults(context, container));
  routes.get("/discovery/:id/rankings", (context) => getRankings(context, container));
  routes.post("/discovery/:id/export", (context) => createExport(context, container));
  routes.get("/discovery/:id/export", (context) => getExport(context, container));
  routes.get("/discovery/:id/export/download", (context) => downloadExport(context, container));

  // Import
  routes.post("/import", (context) => importDataset(context, container));

  // Manual URL validation
  routes.post("/urls/validate", (context) => validateManualUrls(context));

  // Provider verification
  routes.post("/providers/verify", (context) => verifyProviders(context, container));

  return routes;
}
