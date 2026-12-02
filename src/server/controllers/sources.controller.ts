import type { Context } from "hono";

import type { AppContainer } from "../container";
import type { AppBindings } from "../types/api";
import { buildMeta, successBody } from "../utils/response";
import { parseQuery } from "../validators/http";
import { sourcesQuerySchema } from "../validators/sources";

export function getSources(context: Context<AppBindings>, container: AppContainer): Response {
  const query = parseQuery(context, sourcesQuerySchema);
  const result = container.sources.list(query);

  return context.json(
    successBody(
      result.items,
      buildMeta(context.get("requestId"), container.clock.nowIso(), result.pagination),
    ),
    200,
  );
}
