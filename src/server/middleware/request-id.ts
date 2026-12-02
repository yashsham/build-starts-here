import type { MiddlewareHandler } from "hono";

import type { AppBindings } from "../types/api";
import { createRequestId, isValidRequestId } from "../utils/request-id";

export function requestId(): MiddlewareHandler<AppBindings> {
  return async (context, next) => {
    const incoming = context.req.header("x-request-id");
    const id = isValidRequestId(incoming) ? incoming : createRequestId();

    context.set("requestId", id);
    context.header("x-request-id", id);
    context.header("cache-control", "no-store");

    await next();
  };
}
