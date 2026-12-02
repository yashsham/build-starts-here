import { Hono } from "hono";

import { getOpenApiDocument } from "../controllers/openapi.controller";
import type { AppBindings } from "../types/api";

export function openApiRoutes(): Hono<AppBindings> {
  const routes = new Hono<AppBindings>();
  routes.get("/", (context) => getOpenApiDocument(context));
  return routes;
}
