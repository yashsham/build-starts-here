/**
 * CORS middleware — Prompt 13.
 *
 * The browser app can be served from Cloudflare Pages while the API runs on a
 * Cloudflare Worker, so the two are different origins. This middleware answers
 * preflight requests and adds the matching headers to every API response.
 *
 * Only configured origins are allowed; credentials are never allowed because
 * the API authenticates with a Bearer token rather than cookies.
 */

import type { Context, MiddlewareHandler, Next } from "hono";

import type { AppBindings } from "../types/api";

const ALLOWED_METHODS = "GET, POST, PATCH, PUT, DELETE, OPTIONS";
const ALLOWED_HEADERS = [
  "Authorization",
  "Content-Type",
  "Idempotency-Key",
  "X-Request-Id",
  "X-Trace-Id",
].join(", ");

export interface CorsOptions {
  /** Allowed browser origins. `"*"` allows any origin (development only). */
  origins: string[];
}

function resolveOrigin(requestOrigin: string | undefined, allowed: string[]): string | null {
  if (allowed.includes("*")) return "*";
  if (!requestOrigin) return null;
  return allowed.includes(requestOrigin) ? requestOrigin : null;
}

export function cors(options: CorsOptions): MiddlewareHandler<AppBindings> {
  const allowed = options.origins.map((origin) => origin.trim()).filter(Boolean);

  return async function corsMiddleware(context: Context<AppBindings>, next: Next) {
    const requestOrigin = context.req.header("Origin");
    const origin = resolveOrigin(requestOrigin, allowed);

    if (origin) {
      context.res.headers.set("Access-Control-Allow-Origin", origin);
      context.res.headers.set("Access-Control-Allow-Methods", ALLOWED_METHODS);
      context.res.headers.set("Access-Control-Allow-Headers", ALLOWED_HEADERS);
      context.res.headers.set("Access-Control-Max-Age", "86400");
      context.res.headers.set("Vary", "Origin");
    }

    if (context.req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: context.res.headers });
    }

    await next();
    return;
  };
}
