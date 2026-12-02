/**
 * Hono context variables shared by middleware and controllers.
 * Only non-secret request-scoped values belong here.
 */
export interface AppBindings {
  Variables: {
    requestId: string;
  };
}
