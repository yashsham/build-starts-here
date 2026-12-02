import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { createApiApp } from "./server/app";
import { loadConfig } from "./server/config/env";
import { createContainer } from "./server/container";
import { ConfigurationError } from "./server/utils/errors";
import { createRequestId, isValidRequestId } from "./server/utils/request-id";
import { errorBody } from "./server/utils/response";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

type ApiApp = ReturnType<typeof createApiApp>;

let cachedApiApp: ApiApp | undefined;
let cachedApiEnv: unknown;

function getApiApp(env: unknown): ApiApp {
  if (!cachedApiApp || cachedApiEnv !== env) {
    cachedApiApp = createApiApp(createContainer(loadConfig(env)));
    cachedApiEnv = env;
  }
  return cachedApiApp;
}

function isApiRequest(request: Request): boolean {
  const { pathname } = new URL(request.url);
  return pathname === "/api" || pathname.startsWith("/api/");
}

function requestIdFor(request: Request): string {
  const incoming = request.headers.get("x-request-id");
  return isValidRequestId(incoming) ? incoming : createRequestId();
}

function apiFailureResponse(request: Request, error: unknown): Response {
  const requestId = requestIdFor(request);
  const isConfigurationError = error instanceof ConfigurationError;

  // Configuration errors may contain binding names, never values.
  console.error(
    JSON.stringify({
      level: "error",
      event: "api.bootstrap.error",
      requestId,
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : String(error),
      details: isConfigurationError ? error.details : undefined,
    }),
  );

  return new Response(
    JSON.stringify(
      errorBody(
        isConfigurationError ? "CONFIGURATION_ERROR" : "INTERNAL_ERROR",
        isConfigurationError
          ? "Server configuration is invalid."
          : "An unexpected server error occurred.",
        requestId,
        new Date().toISOString(),
      ),
    ),
    {
      status: isConfigurationError ? 503 : 500,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-request-id": requestId,
      },
    },
  );
}

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    if (isApiRequest(request)) {
      try {
        return await getApiApp(env).fetch(request);
      } catch (error) {
        return apiFailureResponse(request, error);
      }
    }

    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
