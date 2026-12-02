import type { Context } from "hono";

import type { AppBindings } from "../types/api";
import { NotImplementedError, ValidationError } from "../utils/errors";
import { parseJson, parseParams, parseQuery } from "../validators/http";
import { paginationQuerySchema, runIdParamsSchema } from "../validators/common";
import { createDiscoverySchema } from "../validators/discovery";

function notImplemented(
  endpoint: string,
  plannedModule: string,
  extraDetails: { path: string; message: string }[] = [],
): never {
  throw new NotImplementedError(
    "This endpoint is part of the API contract but its module is not implemented yet.",
    [
      { path: "endpoint", message: endpoint },
      { path: "plannedModule", message: plannedModule },
      ...extraDetails,
    ],
  );
}

function readIdempotencyKey(context: Context<AppBindings>): string | null {
  const header = context.req.header("Idempotency-Key");
  if (header === undefined) return null;

  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(header)) {
    throw new ValidationError("Invalid Idempotency-Key header.", [
      {
        path: "Idempotency-Key",
        message: "Idempotency-Key must be 8-128 URL-safe characters.",
      },
    ]);
  }
  return header;
}

/**
 * Validates the create-run contract now so clients can integrate early, but
 * deliberately returns 501: no run is created and no fake IDs are produced.
 */
export async function createDiscovery(context: Context<AppBindings>): Promise<Response> {
  await parseJson(context, createDiscoverySchema);
  readIdempotencyKey(context);

  notImplemented("POST /api/v1/discovery", "discovery-orchestration", [
    {
      path: "note",
      message: "Request validation passed; execution waits for the database and provider modules.",
    },
  ]);
}

export function getDiscovery(context: Context<AppBindings>): Response {
  const { id } = parseParams(context, runIdParamsSchema);

  return notImplemented("GET /api/v1/discovery/:id", "discovery-run-repository", [
    { path: "runId", message: id },
  ]);
}

export function listDiscoveryPosts(context: Context<AppBindings>): Response {
  const { id } = parseParams(context, runIdParamsSchema);
  const pagination = parseQuery(context, paginationQuerySchema);

  return notImplemented("GET /api/v1/discovery/:id/posts", "post-repository", [
    { path: "runId", message: id },
    { path: "pagination", message: `limit=${pagination.limit}; offset=${pagination.offset}` },
  ]);
}

export function listDiscoveryCommenters(context: Context<AppBindings>): Response {
  const { id } = parseParams(context, runIdParamsSchema);
  const pagination = parseQuery(context, paginationQuerySchema);

  return notImplemented("GET /api/v1/discovery/:id/commenters", "commenter-profile-repository", [
    { path: "runId", message: id },
    {
      path: "pagination",
      message: `limit=${pagination.limit}; offset=${pagination.offset}`,
    },
  ]);
}

export function getDiscoveryResults(context: Context<AppBindings>): Response {
  const { id } = parseParams(context, runIdParamsSchema);
  const pagination = parseQuery(context, paginationQuerySchema);

  return notImplemented("GET /api/v1/discovery/:id/results", "analysis-and-ranking", [
    { path: "runId", message: id },
    {
      path: "pagination",
      message: `limit=${pagination.limit}; offset=${pagination.offset}`,
    },
  ]);
}
