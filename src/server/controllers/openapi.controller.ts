import type { Context } from "hono";

import { openApiDocument } from "../openapi/document";
import type { AppBindings } from "../types/api";

export function getOpenApiDocument(context: Context<AppBindings>): Response {
  return context.json(openApiDocument, 200);
}
