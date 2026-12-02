import type { Context } from "hono";
import { z } from "zod";

import type { AppBindings } from "../types/api";
import type { AppContainer } from "../container";
import {
  NotFoundError,
  ValidationError,
  DependencyError,
  ConfigurationError,
  NotImplementedError,
} from "../utils/errors";
import { parseJson, parseParams, parseQuery } from "../validators/http";
import { paginationQuerySchema, runIdParamsSchema } from "../validators/common";
import { createDiscoverySchema } from "../validators/discovery";
import { importDatasetSchema } from "../validators/import";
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
 * Create and execute a discovery run using the Post Discovery Engine.
 *
 * Uses PostDiscoveryService for enhanced relevance validation, five-post
 * selection, and metadata validation. Falls back to AcquisitionService if
 * PostDiscoveryService is unavailable.
 */
export async function createDiscovery(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const input = await parseJson(context, createDiscoverySchema);
  const idempotencyKey = readIdempotencyKey(context);

  if (!container.supabase.configured) {
    throw new NotImplementedError("Discovery is not available until Supabase is provisioned.", [
      {
        path: "endpoint",
        message: "POST /api/v1/discovery",
      },
      {
        path: "plannedModule",
        message: "database-and-acquisition",
      },
      {
        path: "note",
        message: "Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to enable discovery.",
      },
    ]);
  }

  // Map the API source string to the PostDiscoveryService source kind
  const sourceKindMap: Record<string, "demo" | "upload" | "manual_urls" | "licensed_provider"> = {
    "demo-dataset": "demo",
    "uploaded-dataset": "upload",
    "linkedin-urls": "manual_urls",
    "licensed-provider": "licensed_provider",
  };

  const sourceKind = sourceKindMap[input.source];
  if (!sourceKind) {
    throw new ValidationError(`Unknown source: ${input.source}`, [
      { path: "source", message: `Source "${input.source}" is not supported.` },
    ]);
  }

  if (sourceKind === "licensed_provider") {
    const config = container.postDiscovery.getSourceConfig(sourceKind);
    if (!config || !config.enabled) {
      throw new ConfigurationError(
        "Licensed provider is not configured. Set LICENSED_PROVIDER_ID, LICENSED_PROVIDER_BASE_URL, and LICENSED_PROVIDER_API_KEY.",
      );
    }
  }

  const postDiscovery = container.postDiscovery;
  if (!postDiscovery) {
    throw new DependencyError("Post discovery service is not available.");
  }

  const result = await postDiscovery.executePostDiscovery(
    container.config.defaultWorkspaceId,
    sourceKind,
    input.phrase,
    input.requestedPostLimit,
    idempotencyKey ?? undefined,
  );

  return context.json(
    {
      data: {
        runId: result.runId,
        phrase: result.phrase,
        sourceId: result.sourceId,
        targetCount: result.selection.targetCount,
        actualCount: result.selection.actualCount,
        completionStatus: result.selection.completionStatus,
        reason: result.selection.reason,
        posts: result.selection.posts.map((p) => ({
          providerPostId: p.post.providerPostId,
          url: p.post.url,
          authorName: p.post.authorName,
          authorProfileUrl: p.post.authorProfileUrl,
          publishedAt: p.post.publishedAt,
          snippet: p.post.snippet,
          matchedPhrase: p.post.matchedPhrase,
          relevanceStatus: p.relevanceValidation.status,
          relevanceConfidence: p.relevanceValidation.confidence,
          relevanceEvidence: p.relevanceValidation.evidence,
          relevanceRationale: p.relevanceValidation.rationale,
          extractionStatus: p.extractionStatus,
          metadataValidation: {
            urlValid: p.metadataValidation.urlValid,
            authorPresent: p.metadataValidation.authorPresent,
            dateValid: p.metadataValidation.dateValid,
            snippetPresent: p.metadataValidation.snippetPresent,
            sourceReferencePresent: p.metadataValidation.sourceReferencePresent,
          },
          sourceReference: p.sourceReference,
        })),
        warnings: result.selection.warnings.concat(result.warnings),
      },
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    201,
  );
}

/**
 * Get a discovery run by ID.
 */
export async function getDiscovery(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const { id } = parseParams(context, runIdParamsSchema);

  if (!container.supabase.configured) {
    throw new NotImplementedError("Discovery is not available until Supabase is provisioned.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id",
      },
      {
        path: "plannedModule",
        message: "database-and-acquisition",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  return context.json(
    {
      data: run,
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    200,
  );
}

/**
 * List posts for a discovery run.
 */
export async function listDiscoveryPosts(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const { id } = parseParams(context, runIdParamsSchema);
  const pagination = parseQuery(context, paginationQuerySchema);

  if (!container.supabase.configured) {
    throw new NotImplementedError("Discovery is not available until Supabase is provisioned.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/posts",
      },
      {
        path: "plannedModule",
        message: "database-and-acquisition",
      },
    ]);
  }

  const result = await container.repositories.discoveredPosts.listByRun(id, pagination);

  return context.json(
    {
      data: result,
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    },
    200,
  );
}

/**
 * List commenters for a discovery run.
 */
export async function listDiscoveryCommenters(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const { id } = parseParams(context, runIdParamsSchema);
  const pagination = parseQuery(context, paginationQuerySchema);

  if (!container.supabase.configured) {
    throw new NotImplementedError("Discovery is not available until Supabase is provisioned.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/commenters",
      },
      {
        path: "plannedModule",
        message: "database-and-acquisition",
      },
    ]);
  }

  const result = await container.repositories.commenterProfiles.findByRun(id, pagination);

  return context.json(
    {
      data: result,
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
        pagination: result.pagination,
      },
    },
    200,
  );
}

/**
 * Get discovery results (ranked commenters).
 * Still 501: analysis and ranking is a future module.
 */
export function getDiscoveryResults(context: Context<AppBindings>): Response {
  const { id } = parseParams(context, runIdParamsSchema);
  const pagination = parseQuery(context, paginationQuerySchema);

  throw new NotImplementedError(
    "This endpoint is part of the API contract but its module is not implemented yet.",
    [
      { path: "endpoint", message: "GET /api/v1/discovery/:id/results" },
      { path: "plannedModule", message: "analysis-and-ranking" },
      { path: "runId", message: id },
      {
        path: "pagination",
        message: `limit=${pagination.limit}; offset=${pagination.offset}`,
      },
    ],
  );
}

/**
 * Import a CSV/JSON dataset file.
 */
export async function importDataset(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const input = await parseJson(context, importDatasetSchema);

  const acquisitionService = container.acquisition;
  if (!acquisitionService) {
    throw new DependencyError("Acquisition service is not available.");
  }

  throw new NotImplementedError("Dataset file import via multipart/form-data is not yet wired.", [
    { path: "endpoint", message: "POST /api/v1/import" },
    { path: "plannedModule", message: "acquisition-import" },
    { path: "datasetId", message: input.datasetId },
  ]);
}

/**
 * Validate and deduplicate manual LinkedIn post URLs without creating a run.
 */
export async function validateManualUrls(context: Context<AppBindings>): Promise<Response> {
  const body = await parseJson(
    context,
    z.object({
      postUrls: z.array(z.string().url()).min(1).max(50),
    }),
  );

  // The acquisition service is not stored in context bindings; it must be
  // accessed via the container. This endpoint is called from acquisition.routes
  // which has access to the container, but Hono doesn't pass it to middleware
  // by default. We return a 501 until the container is wired through context.
  throw new NotImplementedError("Manual URL validation endpoint requires container wiring.", [
    { path: "endpoint", message: "POST /api/v1/urls/validate" },
    { path: "plannedModule", message: "acquisition-url-validation" },
  ]);
}

/**
 * Verify all registered providers.
 */
export async function verifyProviders(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const acquisitionService = container.acquisition;
  if (!acquisitionService) {
    throw new DependencyError("Acquisition service is not available.");
  }

  const results = await acquisitionService.verifyAllProviders();

  return context.json(
    {
      data: results,
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    200,
  );
}
