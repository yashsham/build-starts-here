/**
 * Hono context variables shared by middleware and controllers.
 * Only non-secret request-scoped values belong here.
 */
export interface AppBindings {
  Variables: {
    requestId: string;
    traceId: string;
    discoveryRunId: string | undefined;
    auth: AuthContext;
    workspaceId: string;
  };
}

/** Authenticated user context attached to request. */
export interface AuthContext {
  userId: string;
  email: string | null;
  workspaceId: string;
}
