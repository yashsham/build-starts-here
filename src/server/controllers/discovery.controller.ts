import type { Context } from "hono";
import { z } from "zod";

import type { AppBindings } from "../types/api";
import type { AppContainer } from "../container";
import {
  NotFoundError,
  NotImplementedError,
  ValidationError,
  DependencyError,
  ConfigurationError,
} from "../utils/errors";
import { parseJson, parseParams, parseQuery } from "../validators/http";
import { paginationQuerySchema, runIdParamsSchema } from "../validators/common";
import { createDiscoverySchema } from "../validators/discovery";
import { sourceIdToKind } from "../utils/commenter-identity";
import { sanitizeFilename, ExportFormat, ExportScopeConfig } from "../domain/value-objects/export";
import { TargetCategoryRegistry } from "../services/target-category-registry";
import { requireAuth } from "../middleware/auth";

const COMPLETENESS_WEIGHTS: Record<string, number> = {
  displayName: 20,
  canonicalProfileUrl: 20,
  currentRole: 20,
  organization: 15,
  location: 15,
  professionalBackground: 10,
};

const EXPORT_STATUS_COMPLETED = "completed";
const EXPORT_STATUS_PROCESSING = "processing";
const EXPORT_STATUS_FAILED = "failed";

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
 * Maps the API source string to the PostDiscoveryService source kind,
 * validates the phrase and source, then executes the full 12-step pipeline.
 */
export async function createDiscovery(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const input = await parseJson(context, createDiscoverySchema);
  const idempotencyKey = readIdempotencyKey(context);

  if (!container.supabase.configured) {
    throw new DependencyError("Discovery requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "POST /api/v1/discovery",
      },
      {
        path: "note",
        message: "Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to enable discovery.",
      },
    ]);
  }

  const postDiscovery = container.postDiscovery;
  if (!postDiscovery) {
    throw new DependencyError("Post discovery service is not available.");
  }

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
    const config = postDiscovery.getSourceConfig(sourceKind);
    if (!config || !config.enabled) {
      throw new ConfigurationError(
        "Licensed provider is not configured. Set LICENSED_PROVIDER_ID, LICENSED_PROVIDER_BASE_URL, and LICENSED_PROVIDER_API_KEY.",
      );
    }
  }

  const result = await postDiscovery.executePostDiscovery(
    auth.workspaceId,
    sourceKind,
    input.phrase,
    input.requestedPostLimit,
    idempotencyKey ?? undefined,
    auth.userId,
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
 * Verifies ownership through RLS and authenticated context.
 */
export async function getDiscovery(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const { id } = parseParams(context, runIdParamsSchema);

  if (!container.supabase.configured) {
    throw new DependencyError("Discovery requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id",
      },
    ]);
  }

  // RLS will filter by ownership, but we also verify at application layer
  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership (defense in depth)
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  const commenterExtraction = {
    status: run.status as "pending" | "running" | "completed" | "partial" | "failed",
    uniqueCommenters: run.counts.commenters,
    relationships: run.counts.relationships,
  };

  return context.json(
    {
      data: {
        ...run,
        commenterExtraction,
      },
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    200,
  );
}

/**
 * Trigger commenter extraction for all discovered posts in a run.
 * Verifies ownership before proceeding.
 */
export async function extractCommenters(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const { id } = parseParams(context, runIdParamsSchema);

  if (!container.supabase.configured) {
    throw new DependencyError("Commenter extraction requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "POST /api/v1/discovery/:id/commenters/extract",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  const sourceKind = sourceIdToKind(run.sourceId);

  const result = await container.commenterExtraction.extractCommentersForRun(
    auth.workspaceId,
    run.id,
    run.sourceId,
    sourceKind,
    container.config.providers.licensed?.providerId ?? null,
  );

  return context.json(
    {
      data: result,
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    200,
  );
}

/**
 * Get a single commenter profile by ID for a discovery run.
 *
 * Returns structured profile details, available professional fields,
 * provenance, completeness, and enrichment status.
 * Verifies ownership through RLS and authenticated context.
 */
export async function getDiscoveryCommenter(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
      profileId: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id, profileId } = params;

  if (!container.supabase.configured) {
    throw new DependencyError("Commenter profile requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/commenters/:profileId",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  const profile = await container.repositories.commenterProfiles.findById(profileId);
  if (!profile) {
    throw new NotFoundError(`Commenter profile "${profileId}" not found.`);
  }

  // Verify the commenter belongs to this run (through relationships)
  const relationships = await container.repositories.postCommenterRelationships.listByCommenter(
    profileId,
    { limit: 100, offset: 0 },
  );

  const isInRun = relationships.items.some((r) => r.runId === id);
  if (!isInRun) {
    throw new ValidationError("Commenter not associated with this discovery run.", [
      { path: "profileId", message: "Commenter not found in this run." },
    ]);
  }

  // Get associated posts for this commenter
  const postsResult = await container.repositories.discoveredPosts.listByRun(id, {
    limit: 1000,
    offset: 0,
  });
  const postMap = new Map(postsResult.items.map((p) => [p.id, p]));

  const associatedPosts = relationships.items
    .filter((r) => r.runId === id)
    .map((r) => {
      const post = postMap.get(r.postId);
      return {
        postId: r.postId,
        postUrl: post?.canonicalUrl ?? null,
        commentedAt: r.firstCommentAt ?? r.lastCommentAt ?? null,
        extractionStatus: r.extractionStatus,
      };
    });

  const missingFields = [
    !profile.displayName && "displayName",
    !profile.canonicalProfileUrl && "canonicalProfileUrl",
    !profile.currentRole && "currentRole",
    !profile.organization && "organization",
    !profile.location && "location",
  ].filter(Boolean) as string[];

  const availableFields = [
    profile.displayName && "displayName",
    profile.headline && "headline",
    profile.currentRole && "currentRole",
    profile.organization && "organization",
    profile.location && "location",
    profile.providerProfileId && "providerProfileId",
  ].filter(Boolean) as string[];

  const totalWeight = Object.values(COMPLETENESS_WEIGHTS).reduce((sum, w) => sum + w, 0);
  const availableWeight = availableFields.reduce(
    (sum, f) => sum + (COMPLETENESS_WEIGHTS[f] ?? 0),
    0,
  );
  const percentage = totalWeight > 0 ? Math.round((availableWeight / totalWeight) * 100) : 0;

  return context.json(
    {
      data: {
        id: profile.id,
        identityKey: profile.identityKey,
        identityKind: profile.identityKind,
        canonicalProfileUrl: profile.canonicalProfileUrl,
        displayName: profile.displayName,
        headline: profile.headline,
        currentRole: profile.currentRole,
        organization: profile.organization,
        location: profile.location,
        providerProfileId: profile.providerProfileId,
        associatedPosts,
        completeness: {
          percentage,
          availableFields,
          missingFields,
          enrichmentStatus: "completed",
          dataFreshness: profile.lastSeenAt ?? null,
        },
        enrichmentStatus: "completed",
        lastEnrichedAt: profile.lastSeenAt ?? null,
        provenance: profile.provenance,
        firstSeenAt: profile.firstSeenAt,
        lastSeenAt: profile.lastSeenAt,
      },
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    200,
  );
}

/**
 * Trigger AI analysis for all commenter profiles in a discovery run.
 * Verifies ownership before proceeding.
 */
export async function analyseProfiles(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id } = params;

  if (!container.supabase.configured) {
    throw new DependencyError("AI analysis requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "POST /api/v1/discovery/:id/analyse",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  const result = await container.profileAnalysis.analyseProfilesForRun(
    auth.workspaceId,
    run.id,
    run.sourceId,
    sourceIdToKind(run.sourceId),
    container.config.providers.licensed?.providerId ?? null,
  );

  return context.json(
    {
      data: result,
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    200,
  );
}

/**
 * Get analysis results for a discovery run.
 * Verifies ownership through authenticated context.
 */
export async function getAnalysis(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id } = params;

  if (!container.supabase.configured) {
    throw new DependencyError("Analysis results require a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/analysis",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  const pagination = parseQuery(context, paginationQuerySchema);
  const analyses = await container.repositories.profileAnalyses.listByRun(id, pagination);

  return context.json(
    {
      data: {
        runId: id,
        analyses: analyses.items,
        pagination: analyses.pagination,
      },
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
        pagination: analyses.pagination,
      },
    },
    200,
  );
}

/**
 * Trigger semantic embedding evaluation for all commenter profiles in a
 * discovery run.
 * Verifies ownership before proceeding.
 */
export async function evaluateSemanticSimilarity(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id } = params;

  if (!container.supabase.configured) {
    throw new DependencyError("Semantic evaluation requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "POST /api/v1/discovery/:id/semantic-evaluate",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  const targetCategoryRegistry = new TargetCategoryRegistry();
  const targetCategories = targetCategoryRegistry.getAllCategories().map((c) => ({
    id: c.id,
    label: c.label,
    description: c.description,
    semanticDocument: c.semanticDocument,
  }));

  const expectedDimensions = container.profileAnalysis.getEmbeddingProvider()
    ? container.profileAnalysis.getEmbeddingProvider()!.dimensions
    : 0;

  const result = await container.semanticEvaluation.evaluateSemanticSimilarityForRun(
    {
      embedDocuments: async (
        documents: Array<{ commenterId: string; content: string; inputHash: string }>,
        expectedDims: number,
      ) => {
        // Use the embedding service from profileAnalysis if available
        // For now, return empty results - the embedding service is wired
        // through container but not directly accessible here
        return {
          results: documents.map((d) => ({
            commenterId: d.commenterId,
            vector: [],
            dimensions: expectedDims,
            modelId: "none",
            provider: "none",
            inputHash: d.inputHash,
            latencyMs: 0,
            tokensUsed: null,
            error: {
              code: "EMBEDDING_SERVICE_NOT_WIRED",
              message: "Embedding service not directly accessible from controller.",
            },
          })),
          cacheHits: 0,
          providerLimitReached: false,
        };
      },
      getProvider: () => ({
        id: container.profileAnalysis.getEmbeddingProvider()?.id ?? "none",
        modelId: container.profileAnalysis.getEmbeddingProvider()?.modelId ?? "none",
        dimensions: container.profileAnalysis.getEmbeddingProvider()?.dimensions ?? 0,
        enabled: container.profileAnalysis.getEmbeddingProvider()?.enabled ?? false,
      }),
    },
    targetCategories,
    auth.workspaceId,
    run.id,
    run.sourceId,
    sourceIdToKind(run.sourceId),
    container.config.providers.licensed?.providerId ?? null,
    expectedDimensions,
  );

  return context.json(
    {
      data: result,
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    200,
  );
}

/**
 * Get semantic evaluation results for a discovery run.
 * Verifies ownership through authenticated context.
 */
export async function getSemanticEvaluation(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id } = params;

  if (!container.supabase.configured) {
    throw new DependencyError("Semantic evaluation results require a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/semantic-evaluation",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  const pagination = parseQuery(context, paginationQuerySchema);

  return context.json(
    {
      data: {
        runId: id,
        semanticEvaluation: null,
        message: "Semantic evaluation results are stored in profile embeddings. Use POST /:id/semantic-evaluate to generate.",
        pagination,
      },
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
        pagination,
      },
    },
    200,
  );
}

/**
 * List posts for a discovery run.
 * Verifies ownership through authenticated context.
 */
export async function listDiscoveryPosts(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const { id } = parseParams(context, runIdParamsSchema);
  const pagination = parseQuery(context, paginationQuerySchema);

  if (!container.supabase.configured) {
    throw new DependencyError("Discovery requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/posts",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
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
 *
 * Returns unique commenter count, commenter profile details, associated post
 * IDs and URLs, extraction status, and source provenance. Paginated.
 * Verifies ownership through authenticated context.
 */
export async function listDiscoveryCommenters(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const { id } = parseParams(context, runIdParamsSchema);
  const pagination = parseQuery(context, paginationQuerySchema);

  if (!container.supabase.configured) {
    throw new DependencyError("Discovery requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/commenters",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  // 1. Commenter profiles for this run (paginated)
  const profilesResult = await container.repositories.commenterProfiles.findByRun(id, pagination);
  const commenterIds = new Set(profilesResult.items.map((p) => p.id));

  // 2. All relationships for this run to build commenter → post associations
  const relationshipsResult = await container.repositories.postCommenterRelationships.listByRun(
    id,
    { limit: 1000, offset: 0 },
  );

  // 3. All posts for this run to build postId → url map
  const postsResult = await container.repositories.discoveredPosts.listByRun(id, {
    limit: 1000,
    offset: 0,
  });
  const postUrlById = new Map(postsResult.items.map((p) => [p.id, p.canonicalUrl ?? null]));

  // Build commenter → associated posts
  const postsByCommenter = new Map<
    string,
    Array<{
      postId: string;
      postUrl: string | null;
      commentedAt: string | null;
      extractionStatus: string;
    }>
  >();
  for (const rel of relationshipsResult.items) {
    if (!commenterIds.has(rel.commenterId)) continue;
    let list = postsByCommenter.get(rel.commenterId);
    if (!list) {
      list = [];
      postsByCommenter.set(rel.commenterId, list);
    }
    list.push({
      postId: rel.postId,
      postUrl: postUrlById.get(rel.postId) ?? null,
      commentedAt: rel.firstCommentAt ?? rel.lastCommentAt ?? null,
      extractionStatus: rel.extractionStatus,
    });
  }

  const commenters = profilesResult.items.map((profile) => ({
    id: profile.id,
    identityKey: profile.identityKey,
    identityKind: profile.identityKind,
    canonicalProfileUrl: profile.canonicalProfileUrl,
    displayName: profile.displayName,
    headline: profile.headline,
    currentRole: profile.currentRole,
    organization: profile.organization,
    location: profile.location,
    providerProfileId: profile.providerProfileId,
    provenance: profile.provenance,
    associatedPosts: postsByCommenter.get(profile.id) ?? [],
    extractionStatus: "complete",
  }));

  return context.json(
    {
      data: {
        runId: id,
        uniqueCommenterCount: profilesResult.pagination.total,
        commenters,
        pagination: profilesResult.pagination,
      },
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
        pagination: profilesResult.pagination,
      },
    },
    200,
  );
}

/**
 * Get discovery results (ranked commenters).
 *
 * Returns paginated, sorted relevance rankings for all commenter profiles
 * in a discovery run. Each entry includes overall score, dimension scores,
 * evidence strength, explanation, and associated posts.
 * Verifies ownership through authenticated context.
 */
export async function getDiscoveryResults(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id } = params;
  const pagination = parseQuery(context, paginationQuerySchema);

  if (!container.supabase.configured) {
    throw new DependencyError("Discovery results require a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/results",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  // Check if scores exist for this run
  const existingScores = await container.repositories.relevanceScores.listByRun(
    id,
    { limit: 1, offset: 0 },
  );

  if (existingScores.items.length === 0) {
    return context.json(
      {
        data: {
          runId: id,
          message:
            "No ranking scores found for this run. Run analysis and scoring first.",
          items: [],
          pagination: pagination,
        },
        meta: {
          requestId: context.get("requestId"),
          timestamp: new Date().toISOString(),
          pagination: pagination,
        },
      },
      200,
    );
  }

  // Build aggregated result from stored scores
  const allScores = await container.repositories.relevanceScores.listByRun(id, {
    limit: 1000,
    offset: 0,
  });

  const profiles = await container.repositories.commenterProfiles.findByRun(id, {
    limit: 1000,
    offset: 0,
  });

  const profileMap = new Map(profiles.items.map((p) => [p.id, p]));

  const perProfile = allScores.items.map((score) => {
    const profile = profileMap.get(score.commenterId);
    return {
      commenterId: score.commenterId,
      overallScore: score.total,
      dimensionScores: [],
      evidenceStrength: [],
      relevanceCategory:
        score.total >= 70
          ? "high"
          : score.total >= 40
            ? "medium"
            : score.total >= 15
              ? "low"
              : "insufficient_evidence",
      confidence: (score.confidence as "low" | "medium" | "high") ?? "low",
      explanation: {
        summary: score.rationale,
        positiveEvidence: [],
        missingEvidence: [],
        conflictingEvidence: [],
        methodology: `Ranking version: v1`,
      },
      rankingVersion: "v1",
      computedAt: score.computedAt,
      warnings: [],
    } as never;
  });

  const aggregatedResult = {
    runId: id,
    workspaceId: auth.workspaceId,
    sourceId: run.sourceId,
    status: "completed" as const,
    startedAt: run.startedAt ?? "",
    completedAt: run.completedAt ?? "",
    totalProfiles: profiles.items.length,
    profilesRanked: allScores.items.length,
    profilesSkipped: 0,
    profilesFailed: 0,
    rankingConfiguration: {
      version: "v1",
      name: "default-school-ecosystem-ranking",
      description: "Default ranking configuration",
      weights: {
        school_ecosystem: 30,
        decision_maker_relationships: 25,
        k12_b2b_professional: 20,
        multi_school_experience: 15,
        evidence_strength: 10,
      },
      categoryThresholds: {
        high: 70,
        medium: 40,
        low: 15,
        insufficient_evidence: 0,
      },
    },
    perProfile,
    warnings: [],
    error: null,
  } as never;

  // Use ranking service to sort, filter, paginate
  const filter: {
    category?: string;
    indicators?: string[];
    minScore?: number;
    maxScore?: number;
  } = {};

  const categoryParam = context.req.query("category");
  if (categoryParam) filter.category = categoryParam as any;

  const minScoreParam = context.req.query("minScore");
  if (minScoreParam) filter.minScore = parseInt(minScoreParam, 10);

  const maxScoreParam = context.req.query("maxScore");
  if (maxScoreParam) filter.maxScore = parseInt(maxScoreParam, 10);

  const ranked = container.ranking.rankProfiles(
    aggregatedResult,
    filter as never,
    { limit: pagination.limit, offset: pagination.offset },
  );

  // Load associated posts for the page entries
  const entriesWithPosts = await container.ranking.loadAssociatedPosts(
    ranked.items as never,
    id,
  );

  return context.json(
    {
      data: {
        runId: id,
        items: entriesWithPosts,
        pagination: ranked.pagination,
        rankingConfiguration: ranked.rankingConfiguration,
        computedAt: ranked.computedAt,
      },
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
        pagination: ranked.pagination,
      },
    },
    200,
  );
}

/**
 * Get rankings for a discovery run (alias for results with ranking focus).
 *
 * Returns paginated, sorted relevance rankings with filter support.
 */
export async function getRankings(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  return getDiscoveryResults(context, container);
}

/**
 * Create an export request for a discovery run.
 *
 * Validates the request, creates an export record, generates the export
 * data, and returns the export metadata.
 * Verifies ownership through authenticated context.
 */
export async function createExport(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id } = params;

  if (!container.supabase.configured) {
    throw new DependencyError("Export requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "POST /api/v1/discovery/:id/export",
      },
    ]);
  }

  const run = await container.repositories.discoveryRuns.findById(id);
  if (!run) {
    throw new NotFoundError(`Discovery run "${id}" not found.`);
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this discovery run.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  const input = await parseJson(
    context,
    z.object({
      format: z.enum(["csv", "json"]),
      scope: z.object({
        scope: z.enum(["all", "selected"]),
        profileIds: z.array(z.string()).optional(),
        includePosts: z.boolean().default(true),
        includeRelationships: z.boolean().default(true),
        includeAnalysis: z.boolean().default(true),
        includeRankings: z.boolean().default(true),
      }),
    }),
  );

  const request = container.exportService.validateExportRequest(
    id,
    input.format,
    input.scope as ExportScopeConfig,
    auth.userId,
  );

  const exportRecord = await container.exportService.createExportRecord(request);

  // Update status to processing
  await container.exportService.updateExportStatus(
    exportRecord.id,
    EXPORT_STATUS_PROCESSING,
  );

  try {
    // Generate export data
    const packageData = await container.exportService.generateExportData(
      id,
      input.format,
      input.scope as ExportScopeConfig,
      auth.workspaceId,
    );

    // Update status to completed
    await container.exportService.updateExportStatus(
      exportRecord.id,
      EXPORT_STATUS_COMPLETED,
      null,
    );

    return context.json(
      {
        data: {
          exportId: exportRecord.id,
          format: input.format,
          scope: input.scope,
          status: EXPORT_STATUS_COMPLETED,
          recordCounts: packageData.metadata.recordCounts,
          partialExtractionWarning:
            packageData.metadata.partialExtractionWarning,
          createdAt: exportRecord.createdAt,
        },
        meta: {
          requestId: context.get("requestId"),
          timestamp: new Date().toISOString(),
        },
      },
      201,
    );
  } catch (error) {
    await container.exportService.updateExportStatus(
      exportRecord.id,
      EXPORT_STATUS_FAILED,
      error instanceof Error
        ? { code: error.constructor.name, message: error.message }
        : { code: "UnknownError", message: "Export generation failed." },
    );
    throw error;
  }
}

/**
 * Get export record status by ID.
 * Verifies ownership through authenticated context.
 */
export async function getExport(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id } = params;

  if (!container.supabase.configured) {
    throw new DependencyError("Export requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/export",
      },
    ]);
  }

  const exportRecord = await container.exportService.getExportRecord(id);
  if (!exportRecord) {
    throw new NotFoundError(`Export "${id}" not found.`);
  }

  // Verify ownership through the discovery run
  const run = await container.repositories.discoveryRuns.findById(exportRecord.discoveryRunId);
  if (!run) {
    throw new NotFoundError(`Discovery run for export not found.`);
  }

  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this export.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  return context.json(
    {
      data: {
        exportId: exportRecord.id,
        runId: exportRecord.discoveryRunId,
        format: exportRecord.exportFormat,
        status: exportRecord.exportStatus,
        requestedBy: exportRecord.requestedBy,
        requestedAt: exportRecord.requestedAt,
        completedAt: exportRecord.completedAt,
        metadata: exportRecord.metadata,
        errorSummary: exportRecord.errorSummary,
        createdAt: exportRecord.createdAt,
        updatedAt: exportRecord.updatedAt,
      },
      meta: {
        requestId: context.get("requestId"),
        timestamp: new Date().toISOString(),
      },
    },
    200,
  );
}

/**
 * Download export file content.
 * Verifies ownership through authenticated context.
 */
export async function downloadExport(
  context: Context<AppBindings>,
  container: AppContainer,
): Promise<Response> {
  const auth = requireAuth(context);
  const params = parseParams(
    context,
    z.object({
      id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
    }),
  );
  const { id } = params;

  if (!container.supabase.configured) {
    throw new DependencyError("Export download requires a configured Supabase connection.", [
      {
        path: "endpoint",
        message: "GET /api/v1/discovery/:id/export/download",
      },
    ]);
  }

  const exportRecord = await container.exportService.getExportRecord(id);
  if (!exportRecord) {
    throw new NotFoundError(`Export "${id}" not found.`);
  }

  if (exportRecord.exportStatus !== EXPORT_STATUS_COMPLETED) {
    throw new ValidationError("Export is not ready for download.", [
      {
        path: "status",
        message: `Export status is "${exportRecord.exportStatus}". Must be "completed" to download.`,
      },
    ]);
  }

  // Re-generate the export data to serve the file
  const run = await container.repositories.discoveryRuns.findById(
    exportRecord.discoveryRunId,
  );
  if (!run) {
    throw new NotFoundError(
      `Discovery run "${exportRecord.discoveryRunId}" not found.`,
    );
  }

  // Verify workspace ownership
  if (run.workspaceId !== auth.workspaceId) {
    throw new ValidationError("Access denied: you do not own this export.", [
      { path: "id", message: "Resource belongs to another user." },
    ]);
  }

  // We need to re-generate the data. Since we don't store the actual
  // file content, we re-generate from the stored scope config.
  // The scope config is stored in metadata.
  const scopeConfigVar = exportRecord.metadata as
    | { scope: ExportScopeConfig }
    | undefined;
  const packageData = await container.exportService.generateExportData(
    exportRecord.discoveryRunId,
    exportRecord.exportFormat as ExportFormat,
    scopeConfigVar?.scope ?? {
      scope: "all",
      includePosts: true,
      includeRelationships: true,
      includeAnalysis: true,
      includeRankings: true,
    } as ExportScopeConfig,
    auth.workspaceId,
  );

  let content: string;
  let contentType: string;
  let filename: string;

  if (exportRecord.exportFormat === "csv") {
    content = container.exportService.generateCsv(packageData);
    contentType = "text/csv; charset=utf-8";
    filename = sanitizeFilename(
      `edxso-export-${exportRecord.discoveryRunId}-${new Date().toISOString().slice(0, 10)}.csv`,
    );
  } else {
    const scopeConfigValue: ExportScopeConfig = scopeConfigVar?.scope ?? {
      scope: "all",
      includePosts: true,
      includeRelationships: true,
      includeAnalysis: true,
      includeRankings: true,
    } as ExportScopeConfig;
    content = container.exportService.generateJson(run, packageData, scopeConfigValue);
    contentType = "application/json; charset=utf-8";
    filename = sanitizeFilename(
      `edxso-export-${exportRecord.discoveryRunId}-${new Date().toISOString().slice(0, 10)}.json`,
    );
  }

  return new Response(content, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(content.length),
    },
  });
}
