import type { Context } from "hono";

import type { AppContainer } from "../container";
import type { AppBindings } from "../types/api";
import { buildMeta, successBody } from "../utils/response";

export async function getHealth(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const report = await container.health.check();
  const statusCode = report.status === "unhealthy" ? 503 : 200;

  return context.json(
    successBody(report, buildMeta(context.get("requestId"), container.clock.nowIso())),
    statusCode,
  );
}
