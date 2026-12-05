/**
 * Authentication & Authorization Middleware — Prompt 13.
 *
 * Validates Supabase JWT, extracts user identity, and enforces ownership
 * checks before allowing access to private resources.
 */

import type { Context, Next } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { AppBindings } from "../types/api";
import type { SupabaseConfig } from "../config/env";
import { ValidationError, NotFoundError, AppError } from "../utils/errors";

/** JWKS cache for Supabase Auth JWT verification. */
let jwksCache: ReturnType<typeof createRemoteJWKSet> | null = null;
let jwksCacheExpiry = 0;

/** Authenticated user context attached to request. */
export interface AuthContext {
  userId: string;
  email: string | null;
  workspaceId: string;
}

/** Extended Hono context variables with auth. */
declare module "hono" {
  interface ContextVariableMap {
    auth: AuthContext;
    workspaceId: string;
  }
}

/**
 * Get or create the JWKS client for Supabase Auth.
 * Caches for 1 hour (Supabase rotates keys infrequently).
 */
function getJwks(supabaseUrl: string): ReturnType<typeof createRemoteJWKSet> {
  const now = Date.now();
  if (jwksCache && now < jwksCacheExpiry) {
    return jwksCache;
  }

  const jwksUrl = new URL("/auth/v1/keys", supabaseUrl).toString();
  jwksCache = createRemoteJWKSet(new URL(jwksUrl), {
    cacheMaxAge: 3600_000, // 1 hour
    cooldownDuration: 60_000, // 1 minute
  });
  jwksCacheExpiry = now + 3600_000;
  return jwksCache;
}

/**
 * Verify a Supabase JWT and return the payload.
 * Throws ValidationError if token is invalid, expired, or malformed.
 */
export async function verifySupabaseJwt(
  token: string,
  supabaseConfig: SupabaseConfig,
  skipVerification = false,
): Promise<JWTPayload & { sub: string; email?: string }> {
  // Test mode: decode without verification (for testing only)
  if (skipVerification) {
    try {
      return decodeJwtPayload(token);
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      throw new ValidationError("Invalid token format.", [
        { path: "Authorization", message: "Please log in again." },
      ]);
    }
  }

  const jwks = getJwks(supabaseConfig.url);

  try {
    const { payload } = await jwtVerify(token, jwks, {
      issuer: `${supabaseConfig.url}/auth/v1`,
      audience: "authenticated",
    });

    if (!payload.sub) {
      throw new ValidationError("Invalid token: missing subject claim.");
    }

    return payload as JWTPayload & { sub: string; email?: string };
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw new ValidationError("Invalid or expired authentication token.", [
      { path: "Authorization", message: "Please log in again." },
    ]);
  }
}

/**
 * Reads the workspace ID from the token claims.
 * Supabase stores it in `app_metadata.workspace_id`; the user ID is the
 * fallback so every authenticated request still has an isolated workspace.
 */
function readWorkspaceId(payload: JWTPayload & { sub: string }): string {
  const appMetadata = payload["app_metadata"];
  if (appMetadata && typeof appMetadata === "object") {
    const workspaceId = (appMetadata as Record<string, unknown>)["workspace_id"];
    if (typeof workspaceId === "string" && workspaceId.trim().length > 0) {
      return workspaceId;
    }
  }
  return payload.sub;
}

/**
 * Extract the Authorization header Bearer token.
 */
function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== "bearer") return null;
  return parts[1] ?? null;
}

/**
 * Decodes a JWT payload without verifying its signature.
 * Only used when JWT verification is explicitly skipped (test mode).
 */
function decodeJwtPayload(token: string): JWTPayload & { sub: string; email?: string } {
  const parts = token.split(".");
  const encodedPayload = parts[1];
  if (parts.length !== 3 || !encodedPayload) {
    throw new ValidationError("Invalid token format.");
  }
  const payload = JSON.parse(atob(encodedPayload)) as JWTPayload & { sub?: string };
  if (!payload.sub) {
    throw new ValidationError("Invalid token: missing subject claim.");
  }
  return payload as JWTPayload & { sub: string; email?: string };
}

/**
 * Authentication middleware.
 * Validates Supabase JWT and attaches user context to request.
 * Public routes (health, openapi) should skip this middleware.
 */
/** Authentication middleware.
 * Validates Supabase JWT and attaches user context to request.
 * Public routes (health, openapi) should skip this middleware.
 * When authConfig.skipJwtVerification is true, token is decoded without JWKS verification (for testing).
 */
export function createAuthMiddleware(
  supabaseConfig: SupabaseConfig | null,
  authConfig?: { skipJwtVerification?: boolean },
) {
  return async function authMiddleware(context: Context<AppBindings>, next: Next) {
    // If Supabase is not configured, allow unauthenticated access (backwards compatibility)
    if (!supabaseConfig) {
      // Provide a default workspace context for unauthenticated requests
      context.set("auth", {
        userId: "anonymous",
        email: null,
        workspaceId: "default",
      });
      context.set("workspaceId", "default");
      return next();
    }

    const authHeader = context.req.header("Authorization");
    const token = extractBearerToken(authHeader);

    if (!token) {
      throw new ValidationError("Authentication required.", [
        { path: "Authorization", message: "Bearer token is required." },
      ]);
    }

    // Determine if we should skip JWT verification
    const skipVerification = authConfig?.skipJwtVerification;

    // If skipJwtVerification is set, decode the token without JWKS verification (for testing)
    let payload: JWTPayload & { sub: string; email?: string };
    if (skipVerification) {
      payload = decodeJwtPayload(token);
    } else {
      const jwks = getJwks(supabaseConfig.url);
      try {
        const { payload: jwtPayload } = await jwtVerify(token, jwks, {
          issuer: `${supabaseConfig.url}/auth/v1`,
          audience: "authenticated",
        });
        payload = jwtPayload as JWTPayload & { sub: string; email?: string };
      } catch (error) {
        if (error instanceof ValidationError) throw error;
        throw new ValidationError("Invalid or expired authentication token.", [
          { path: "Authorization", message: "Please log in again." },
        ]);
      }
    }

    // Extract workspace from token claims or use user_id as workspace
    // Supabase puts user_id in sub, workspace can be in app_metadata.workspace_id
    const workspaceId = readWorkspaceId(payload);

    const authContext: AuthContext = {
      userId: payload.sub,
      email: payload.email ?? null,
      workspaceId,
    };

    context.set("auth", authContext);
    context.set("workspaceId", workspaceId);

    return next();
  };
}

/**
 * Optional authentication middleware.
 * Attaches auth context if valid token present, otherwise continues unauthenticated.
 * Useful for routes that work both with and without auth.
 * When authConfig.skipJwtVerification is true, token is decoded without JWKS verification (for testing).
 */
export function createOptionalAuthMiddleware(
  supabaseConfig: SupabaseConfig | null,
  authConfig?: { skipJwtVerification?: boolean },
) {
  return async function optionalAuthMiddleware(context: Context<AppBindings>, next: Next) {
    if (!supabaseConfig) {
      context.set("auth", {
        userId: "anonymous",
        email: null,
        workspaceId: "default",
      });
      context.set("workspaceId", "default");
      return next();
    }

    const authHeader = context.req.header("Authorization");
    const token = extractBearerToken(authHeader);

    if (!token) {
      context.set("auth", {
        userId: "anonymous",
        email: null,
        workspaceId: "default",
      });
      context.set("workspaceId", "default");
      return next();
    }

    // Determine if we should skip JWT verification
    const skipVerification = authConfig?.skipJwtVerification;

    // If skipJwtVerification is set, decode the token without JWKS verification (for testing)
    let payload: JWTPayload & { sub: string; email?: string };
    if (skipVerification) {
      payload = decodeJwtPayload(token);
    } else {
      try {
        const jwks = getJwks(supabaseConfig.url);
        const { payload: jwtPayload } = await jwtVerify(token, jwks, {
          issuer: `${supabaseConfig.url}/auth/v1`,
          audience: "authenticated",
        });
        payload = jwtPayload as JWTPayload & { sub: string; email?: string };
      } catch {
        // Invalid token, treat as unauthenticated
        context.set("auth", {
          userId: "anonymous",
          email: null,
          workspaceId: "default",
        });
        context.set("workspaceId", "default");
        return next();
      }
    }

    const workspaceId = readWorkspaceId(payload);

    context.set("auth", {
      userId: payload.sub,
      email: payload.email ?? null,
      workspaceId,
    });
    context.set("workspaceId", workspaceId);

    return next();
  };
}

/**
 * Require authentication (used in controllers for explicit checks).
 * Throws if no authenticated user.
 */
export function requireAuth(context: Context<AppBindings>): AuthContext {
  const auth = context.get("auth");
  if (!auth || auth.userId === "anonymous") {
    throw new ValidationError("Authentication required.", [
      { path: "Authorization", message: "Valid session required." },
    ]);
  }
  return auth;
}

/**
 * Assert that the authenticated user owns a discovery run.
 *
 * Ownership is checked on both axes:
 * - `user_id` when the run has an owner (runs created without auth keep `null`).
 * - `workspace_id`, which isolates data per workspace.
 *
 * Throws a ValidationError ("Access denied") when the run belongs to someone
 * else. Used by every controller that resolves a run by id.
 */
export function assertRunOwnership(
  auth: AuthContext,
  run: { workspaceId: string; userId?: string | null },
  resource = "discovery run",
): void {
  const ownedByAnotherUser =
    typeof run.userId === "string" && run.userId.length > 0 && run.userId !== auth.userId;

  if (ownedByAnotherUser || run.workspaceId !== auth.workspaceId) {
    throw new ValidationError(`Access denied: you do not own this ${resource}.`, [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }
}

/**
 * Verify that the authenticated user owns the discovery run.
 * Uses the RLS helper function concept at the application layer.
 */
export async function verifyRunOwnership(
  context: Context<AppBindings>,
  container: {
    supabase: {
      restWithMeta<T>(path: string, init?: unknown): Promise<{ data: T; headers: Headers }>;
    };
  },
  runId: string,
): Promise<{ userId: string | null }> {
  const auth = requireAuth(context);

  const response = await container.supabase.restWithMeta<{ user_id: string | null }[]>(
    `discovery_runs?id=eq.${runId}&select=user_id`,
    { method: "GET" },
  );

  const run = response.data[0];
  if (!run) {
    throw new NotFoundError(`Discovery run "${runId}" not found.`);
  }

  // If run has no user_id (pre-auth data), allow access but log warning
  if (run.user_id === null) {
    return { userId: null };
  }

  if (run.user_id !== auth.userId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "runId", message: "Resource belongs to another user." },
    ]);
  }

  return { userId: run.user_id };
}

/**
 * Verify that the authenticated user owns the export record.
 */
export async function verifyExportOwnership(
  context: Context<AppBindings>,
  container: {
    supabase: {
      restWithMeta<T>(path: string, init?: unknown): Promise<{ data: T; headers: Headers }>;
    };
  },
  exportId: string,
): Promise<{ userId: string | null; runId: string }> {
  const auth = requireAuth(context);

  const response = await container.supabase.restWithMeta<
    { user_id: string | null; discovery_run_id: string }[]
  >(`export_records?id=eq.${exportId}&select=user_id,discovery_run_id`, { method: "GET" });

  const exportRecord = response.data[0];
  if (!exportRecord) {
    throw new NotFoundError(`Export "${exportId}" not found.`);
  }

  // Verify ownership through the discovery run
  const runResponse = await container.supabase.restWithMeta<{ user_id: string | null }[]>(
    `discovery_runs?id=eq.${exportRecord.discovery_run_id}&select=user_id`,
    { method: "GET" },
  );

  const run = runResponse.data[0];
  if (!run) {
    throw new NotFoundError(`Discovery run for export not found.`);
  }

  if (run.user_id !== null && run.user_id !== auth.userId) {
    throw new ValidationError("Access denied: you do not own this export.", [
      { path: "exportId", message: "Resource belongs to another user." },
    ]);
  }

  return { userId: run.user_id, runId: exportRecord.discovery_run_id };
}

/**
 * Scope a query to the authenticated user's workspace.
 * Adds workspace filter to Supabase queries.
 */
export function scopeToWorkspace(context: Context<AppBindings>, baseQuery: string): string {
  const workspaceId = context.get("workspaceId");
  const separator = baseQuery.includes("?") ? "&" : "?";
  return `${baseQuery}${separator}workspace_id=eq.${encodeURIComponent(workspaceId)}`;
}

/**
 * Middleware to enforce that a discovery run belongs to the current user.
 * Use on routes that take :id as a discovery run parameter.
 */
export function createRunOwnershipMiddleware(container: {
  supabase: {
    restWithMeta<T>(path: string, init?: unknown): Promise<{ data: T; headers: Headers }>;
  };
}) {
  return async function runOwnershipMiddleware(context: Context<AppBindings>, next: Next) {
    const runId = context.req.param("id");
    if (!runId) {
      throw new ValidationError("Run ID is required.", [
        { path: "id", message: "Discovery run ID parameter is missing." },
      ]);
    }

    await verifyRunOwnership(context, container, runId);
    return next();
  };
}

/**
 * Error handler for authentication/authorization errors.
 * Returns consistent error responses.
 */
export function authErrorHandler(error: Error, context: Context<AppBindings>) {
  if (error instanceof ValidationError) {
    return context.json(
      {
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      },
      error.status as ContentfulStatusCode,
    );
  }

  if (error instanceof NotFoundError) {
    return context.json(
      {
        error: {
          code: "NOT_FOUND",
          message: error.message,
        },
      },
      404,
    );
  }

  if (error instanceof AppError) {
    return context.json(
      {
        error: {
          code: error.code,
          message: error.message,
        },
      },
      error.status as ContentfulStatusCode,
    );
  }

  // Log unexpected errors but don't expose details
  console.error("Auth error:", error);
  return context.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An authentication error occurred.",
      },
    },
    500,
  );
}
