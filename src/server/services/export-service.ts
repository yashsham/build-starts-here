/**
 * ExportService — Prompt 12.
 *
 * Orchestrates CSV/JSON export of discovery results with full
 * post-commenter relationship traceability.
 */

import type {
  ExportRecord,
  ExportRepository,
  CommenterProfileRepository,
  DiscoveredPostRepository,
  PostCommenterRelationshipRepository,
  ProfileAnalysisRepository,
  RelevanceScoreRepository,
  DiscoveryRunRepository,
} from "../domain/interfaces/repositories";
import type {
  CommenterProfile,
  DiscoveredPost,
  PostCommenterRelationship,
  ProfileAnalysis,
  RelevanceScore,
  DiscoveryRun,
  AnalysisConfidence,
} from "../domain/entities";
import type {
  ExportFormat,
  ExportScopeConfig,
  ExportRequest,
  ExportPackage,
  ExportPostRow,
  ExportCommenterRow,
  ExportRelationshipRow,
  ExportAnalysisRow,
  ExportRankingRow,
} from "../domain/value-objects/export";
import {
  buildJsonExport,
  CSV_COLUMNS,
  JSON_SCHEMA_VERSION,
  rowsToCsv,
  sanitizeFilename,
  validateReferentialIntegrity,
  ExportStatus,
} from "../domain/value-objects/export";
import type { SupabaseGateway } from "../domain/interfaces/services";
import { NotFoundError, ValidationError, DependencyError } from "../utils/errors";
import { SystemClock } from "../utils/clock";
import { logExportOperation } from "../utils/loggers";

const EXPORT_STATUS_QUEUED = "queued";
const EXPORT_STATUS_PROCESSING = "processing";
const EXPORT_STATUS_COMPLETED = "completed";
const EXPORT_STATUS_FAILED = "failed";

const MAX_SELECTED_PROFILES = 1000;
const BATCH_SIZE = 100;

function nowIso(): string {
  return new Date().toISOString();
}

export class ExportService {
  private readonly supabase: SupabaseGateway;
  private readonly clock: SystemClock;
  private readonly discoveryRunRepository: DiscoveryRunRepository;
  private readonly commenterProfileRepository: CommenterProfileRepository;
  private readonly discoveredPostRepository: DiscoveredPostRepository;
  private readonly relationshipRepository: PostCommenterRelationshipRepository;
  private readonly profileAnalysisRepository: ProfileAnalysisRepository;
  private readonly relevanceScoreRepository: RelevanceScoreRepository;
  private readonly exportRepository: ExportRepository;

  constructor(
    supabase: SupabaseGateway,
    clock: SystemClock,
    repositories: {
      discoveryRuns: DiscoveryRunRepository;
      commenterProfiles: CommenterProfileRepository;
      discoveredPosts: DiscoveredPostRepository;
      postCommenterRelationships: PostCommenterRelationshipRepository;
      profileAnalyses: ProfileAnalysisRepository;
      relevanceScores: RelevanceScoreRepository;
      exportRecords: ExportRepository;
    },
  ) {
    this.supabase = supabase;
    this.clock = clock;
    this.discoveryRunRepository = repositories.discoveryRuns;
    this.commenterProfileRepository = repositories.commenterProfiles;
    this.discoveredPostRepository = repositories.discoveredPosts;
    this.relationshipRepository = repositories.postCommenterRelationships;
    this.profileAnalysisRepository = repositories.profileAnalyses;
    this.relevanceScoreRepository = repositories.relevanceScores;
    this.exportRepository = repositories.exportRecords;
  }

  validateExportRequest(
    runId: string,
    format: ExportFormat,
    scopeConfig: ExportScopeConfig,
    requestedBy: string | null,
  ): ExportRequest {
    if (!runId || typeof runId !== "string") {
      throw new ValidationError("Discovery run ID is required.", [
        { path: "runId", message: "Run ID must be a non-empty string." },
      ]);
    }

    if (format !== "csv" && format !== "json") {
      throw new ValidationError("Invalid export format.", [
        { path: "format", message: 'Format must be "csv" or "json".' },
      ]);
    }

    if (!scopeConfig || typeof scopeConfig !== "object") {
      throw new ValidationError("Scope configuration is required.", [
        { path: "scopeConfig", message: "Scope configuration must be provided." },
      ]);
    }

    if (scopeConfig.scope !== "all" && scopeConfig.scope !== "selected") {
      throw new ValidationError("Invalid export scope.", [
        {
          path: "scopeConfig.scope",
          message: 'Scope must be "all" or "selected".',
        },
      ]);
    }

    if (scopeConfig.scope === "selected") {
      if (
        !scopeConfig.profileIds ||
        !Array.isArray(scopeConfig.profileIds) ||
        scopeConfig.profileIds.length === 0
      ) {
        throw new ValidationError("Profile IDs are required for selected scope.", [
          {
            path: "scopeConfig.profileIds",
            message: "Profile IDs must be a non-empty array when scope is 'selected'.",
          },
        ]);
      }

      if (scopeConfig.profileIds.length > MAX_SELECTED_PROFILES) {
        throw new ValidationError(`Too many profile IDs (max ${MAX_SELECTED_PROFILES}).`, [
          {
            path: "scopeConfig.profileIds",
            message: `Profile IDs must not exceed ${MAX_SELECTED_PROFILES}.`,
          },
        ]);
      }
    }

    const boolFields: Array<keyof ExportScopeConfig> = [
      "includePosts",
      "includeRelationships",
      "includeAnalysis",
      "includeRankings",
    ];
    for (const field of boolFields) {
      if (typeof scopeConfig[field] !== "boolean") {
        throw new ValidationError(`Invalid ${field}.`, [
          { path: `scopeConfig.${field}`, message: `${field} must be a boolean.` },
        ]);
      }
    }

    return {
      runId,
      format,
      scopeConfig,
      requestedBy,
    };
  }

  async createExportRecord(request: ExportRequest): Promise<ExportRecord> {
    const now = nowIso();

    const record: ExportRecord = {
      id: crypto.randomUUID(),
      discoveryRunId: request.runId,
      exportFormat: request.format,
      exportStatus: EXPORT_STATUS_QUEUED,
      requestedBy: request.requestedBy,
      requestedAt: now,
      completedAt: null,
      metadata: {
        scope: request.scopeConfig,
        recordCounts: {},
      },
      errorSummary: null,
      createdAt: now,
      updatedAt: now,
    };

    return this.exportRepository.create(record);
  }

  async updateExportStatus(
    exportId: string,
    status: string,
    errorSummary: Record<string, unknown> | null = null,
  ): Promise<ExportRecord> {
    return this.exportRepository.updateStatus(exportId, status, errorSummary);
  }

  async getExportRecord(exportId: string): Promise<ExportRecord | null> {
    return this.exportRepository.findById(exportId);
  }

  /**
   * Resolve the most recent export for a discovery run.
   *
   * The HTTP surface is run-scoped (`/api/v1/discovery/:id/export`), so the
   * export record is looked up by its owning run rather than by export id.
   */
  async getLatestExportForRun(runId: string): Promise<ExportRecord | null> {
    const page = await this.exportRepository.listByRun(runId, { limit: 1, offset: 0 });
    return page.items[0] ?? null;
  }

  async listExportRecords(
    runId: string,
    pagination: { limit: number; offset: number },
  ): Promise<{
    items: ExportRecord[];
    pagination: {
      limit: number;
      offset: number;
      total: number;
      hasMore: boolean;
      nextOffset: number | null;
    };
  }> {
    return this.exportRepository.listByRun(runId, pagination);
  }

  async generateExportData(
    runId: string,
    format: ExportFormat,
    scopeConfig: ExportScopeConfig,
    workspaceId: string,
  ): Promise<ExportPackage> {
    const startTime = Date.now();
    const now = nowIso();
    const scope = scopeConfig.scope ?? "all";
    const warnings: string[] = [];
    logExportOperation(runId, format, scope, 0, 0, false, { runId, stage: "started" });

    const run = await this.discoveryRunRepository.findById(runId);
    if (!run) {
      throw new NotFoundError(`Discovery run "${runId}" not found.`);
    }

    if (run.workspaceId !== workspaceId) {
      throw new ValidationError("Access denied to this discovery run.", [
        { path: "runId", message: "You do not own this discovery run." },
      ]);
    }

    let commenterProfiles: CommenterProfile[] = [];
    let profileOffset = 0;
    let profileHasMore = true;

    while (profileHasMore) {
      const page = await this.commenterProfileRepository.findByRun(runId, {
        limit: BATCH_SIZE,
        offset: profileOffset,
      });
      commenterProfiles = [...commenterProfiles, ...page.items];
      profileHasMore = page.pagination.hasMore;
      profileOffset += page.items.length;
    }

    if (scopeConfig.scope === "selected" && scopeConfig.profileIds) {
      const selectedIds = new Set(scopeConfig.profileIds);
      commenterProfiles = commenterProfiles.filter((p) => selectedIds.has(p.id));

      const foundIds = new Set(commenterProfiles.map((p) => p.id));
      const missingIds = scopeConfig.profileIds.filter((id) => !foundIds.has(id));
      if (missingIds.length > 0) {
        warnings.push(`Profile IDs not found in this run: ${missingIds.join(", ")}`);
      }
    }

    let discoveredPosts: DiscoveredPost[] = [];
    let postOffset = 0;
    let postHasMore = true;

    while (postHasMore) {
      const page = await this.discoveredPostRepository.listByRun(runId, {
        limit: BATCH_SIZE,
        offset: postOffset,
      });
      discoveredPosts = [...discoveredPosts, ...page.items];
      postHasMore = page.pagination.hasMore;
      postOffset += page.items.length;
    }

    let relationships: PostCommenterRelationship[] = [];
    let relOffset = 0;
    let relHasMore = true;

    while (relHasMore) {
      const page = await this.relationshipRepository.listByRun(runId, {
        limit: BATCH_SIZE,
        offset: relOffset,
      });
      relationships = [...relationships, ...page.items];
      relHasMore = page.pagination.hasMore;
      relOffset += page.items.length;
    }

    if (scopeConfig.scope === "selected" && scopeConfig.profileIds) {
      const selectedIds = new Set(scopeConfig.profileIds);
      relationships = relationships.filter((r) => selectedIds.has(r.commenterId));
    }

    let profileAnalyses: ProfileAnalysis[] = [];
    if (scopeConfig.includeAnalysis) {
      let analysisOffset = 0;
      let analysisHasMore = true;

      while (analysisHasMore) {
        const page = await this.profileAnalysisRepository.listByRun(runId, {
          limit: BATCH_SIZE,
          offset: analysisOffset,
        });
        profileAnalyses = [...profileAnalyses, ...page.items];
        analysisHasMore = page.pagination.hasMore;
        analysisOffset += page.items.length;
      }

      if (scopeConfig.scope === "selected" && scopeConfig.profileIds) {
        const selectedIds = new Set(scopeConfig.profileIds);
        profileAnalyses = profileAnalyses.filter((a) => selectedIds.has(a.commenterId));
      }
    }

    let relevanceScores: RelevanceScore[] = [];
    if (scopeConfig.includeRankings) {
      let scoreOffset = 0;
      let scoreHasMore = true;

      while (scoreHasMore) {
        const page = await this.relevanceScoreRepository.listByRun(runId, {
          limit: BATCH_SIZE,
          offset: scoreOffset,
        });
        relevanceScores = [...relevanceScores, ...page.items];
        scoreHasMore = page.pagination.hasMore;
        scoreOffset += page.items.length;
      }

      if (scopeConfig.scope === "selected" && scopeConfig.profileIds) {
        const selectedIds = new Set(scopeConfig.profileIds);
        relevanceScores = relevanceScores.filter((s) => selectedIds.has(s.commenterId));
      }
    }

    const postMap = new Map(discoveredPosts.map((p) => [p.id, p]));
    const commenterMap = new Map(commenterProfiles.map((c) => [c.id, c]));

    const relationshipRows: ExportRelationshipRow[] = relationships.map((r, idx) => ({
      relationshipId: `rel-${idx}`,
      postId: r.postId,
      commenterId: r.commenterId,
      runId: r.runId,
      postUrl: postMap.get(r.postId)?.canonicalUrl ?? null,
      profileUrl: commenterMap.get(r.commenterId)?.canonicalProfileUrl ?? null,
      commentCount: r.commentCount,
      firstCommentAt: r.firstCommentAt,
      lastCommentAt: r.lastCommentAt,
      extractionStatus: r.extractionStatus,
      sourceReference: JSON.stringify({}),
    }));

    const postRows: ExportPostRow[] = discoveredPosts.map((p) => ({
      postId: p.id,
      runId: p.runId,
      providerPostId: p.providerPostId,
      postUrl: p.canonicalUrl,
      authorName: p.authorName,
      authorProfileUrl: p.authorProfileUrl,
      publishedAt: p.publishedAt,
      contentSnippet: p.snippet,
      matchedPhrase: p.matchedPhrase,
      extractionStatus: p.extractionStatus,
      sourceId: p.sourceId,
    }));

    const commenterRows: ExportCommenterRow[] = commenterProfiles.map((c) => ({
      commenterId: c.id,
      runId: runId,
      identityKey: c.identityKey,
      identityKind: c.identityKind,
      canonicalProfileUrl: c.canonicalProfileUrl,
      displayName: c.displayName,
      headline: c.headline,
      currentRole: c.currentRole,
      organization: c.organization,
      location: c.location,
      providerProfileId: c.providerProfileId,
      completenessPercentage: null,
      enrichmentStatus: null,
      firstSeenAt: c.firstSeenAt,
      lastSeenAt: c.lastSeenAt,
    }));

    const analysisRows: ExportAnalysisRow[] = profileAnalyses.map((a) => ({
      analysisId: a.id,
      commenterId: a.commenterId,
      runId: a.runId,
      analysisStatus: a.status,
      schoolEcosystemRelevant: a.assessment?.schoolEcosystemRelevant ?? null,
      decisionAuthority: a.assessment?.decisionAuthority ?? null,
      schoolEcosystemRelevance: a.assessment?.schoolEcosystemRelevance ?? null,
      confidence: null,
      indicators: a.assessment?.indicators ?? [],
      rationale: a.assessment?.rationale ?? null,
      evidenceCount: (a.assessment?.evidence ?? []).length,
      modelProvider: a.model?.provider ?? null,
      modelId: a.model?.modelId ?? null,
      rankingVersion: a.model?.promptVersion ?? null,
      computedAt: a.completedAt ?? null,
    }));

    const rankingRows: ExportRankingRow[] = relevanceScores
      .map((s) => ({
        rank: 1,
        commenterId: s.commenterId,
        overallScore: s.total,
        relevanceCategory:
          s.total >= 70
            ? "high"
            : s.total >= 40
              ? "medium"
              : s.total >= 15
                ? "low"
                : "insufficient_evidence",
        confidence: s.confidence ?? null,
        schoolEcosystemScore: s.components.schoolEcosystem,
        decisionMakerScore: s.components.decisionAuthority,
        k12B2BProfessionalScore: s.components.semanticRelevance,
        multiSchoolScore: s.components.schoolEcosystem,
        evidenceStrengthScore: s.components.evidenceQuality,
        explanation: s.rationale,
        rankingVersion: "",
      }))
      .sort((a, b) => b.overallScore - a.overallScore)
      .map((r, i) => ({ ...r, rank: i + 1 }));

    const integrityErrors = validateReferentialIntegrity(
      postRows,
      commenterRows,
      relationshipRows,
      analysisRows,
      rankingRows,
    );

    if (integrityErrors.length > 0) {
      throw new ValidationError(
        "Referential integrity validation failed.",
        integrityErrors.map((e) => ({ path: "integrity", message: e })),
      );
    }

    const partialExtractionWarning =
      run.status === "partial" || run.status === "failed"
        ? `Warning: This export is based on a ${run.status} discovery run. Some data may be incomplete.`
        : null;

    if (warnings.length > 0) {
      logExportOperation(runId, format, scope, Date.now() - startTime, 0, false, {
        runId,
        stage: "completed_with_warnings",
        warnings,
      });
    }

    const packageData: ExportPackage = {
      exportId: crypto.randomUUID(),
      format,
      runId,
      scopeConfig,
      posts: scopeConfig.includePosts ? postRows : [],
      commenters: commenterRows,
      relationships: scopeConfig.includeRelationships ? relationshipRows : [],
      analyses: scopeConfig.includeAnalysis ? analysisRows : [],
      rankings: scopeConfig.includeRankings ? rankingRows : [],
      metadata: {
        generatedAt: now,
        source: run.sourceId,
        recordCounts: {
          posts: scopeConfig.includePosts ? postRows.length : 0,
          commenters: commenterRows.length,
          relationships: scopeConfig.includeRelationships ? relationshipRows.length : 0,
          analyses: scopeConfig.includeAnalysis ? analysisRows.length : 0,
          rankings: scopeConfig.includeRankings ? rankingRows.length : 0,
        },
        partialExtractionWarning,
      },
    };

    const durationMs = Date.now() - startTime;
    logExportOperation(
      runId,
      format,
      scope,
      durationMs,
      packageData.metadata.recordCounts?.posts ?? 0,
      true,
      {
        runId,
        stage: "completed",
      },
    );
    return packageData;
  }

  generateCsv(packageData: ExportPackage): string {
    const sections: string[] = [];

    if (packageData["posts"].length > 0) {
      sections.push("## Posts");
      sections.push(
        rowsToCsv(
          CSV_COLUMNS["posts"] as string[],
          packageData["posts"] as unknown as Record<string, unknown>[],
        ),
      );
      sections.push("");
    }

    if (packageData["commenters"].length > 0) {
      sections.push("## Commenters");
      sections.push(
        rowsToCsv(
          CSV_COLUMNS["commenters"] as string[],
          packageData["commenters"] as unknown as Record<string, unknown>[],
        ),
      );
      sections.push("");
    }

    if (packageData["relationships"].length > 0) {
      sections.push("## Post-Commenter Relationships");
      sections.push(
        rowsToCsv(
          CSV_COLUMNS["relationships"] as string[],
          packageData["relationships"] as unknown as Record<string, unknown>[],
        ),
      );
      sections.push("");
    }

    if (packageData["analyses"].length > 0) {
      sections.push("## Profile Analyses");
      sections.push(
        rowsToCsv(
          CSV_COLUMNS["analyses"] as string[],
          packageData["analyses"] as unknown as Record<string, unknown>[],
        ),
      );
      sections.push("");
    }

    if (packageData["rankings"].length > 0) {
      sections.push("## Rankings");
      sections.push(
        rowsToCsv(
          CSV_COLUMNS["rankings"] as string[],
          packageData["rankings"] as unknown as Record<string, unknown>[],
        ),
      );
      sections.push("");
    }

    sections.push("## Export Metadata");
    sections.push(
      rowsToCsv(
        ["key", "value"] as string[],
        [
          ["export_id", packageData.exportId] as unknown as [string, string],
          ["run_id", packageData.runId] as unknown as [string, string],
          ["format", packageData.format] as unknown as [string, string],
          ["generated_at", packageData.metadata.generatedAt] as unknown as [string, string],
          ["source", packageData.metadata.source] as unknown as [string, string],
          ["total_posts", String(packageData.metadata.recordCounts.posts)] as unknown as [
            string,
            string,
          ],
          ["total_commenters", String(packageData.metadata.recordCounts.commenters)] as unknown as [
            string,
            string,
          ],
          [
            "total_relationships",
            String(packageData.metadata.recordCounts.relationships),
          ] as unknown as [string, string],
          ["total_analyses", String(packageData.metadata.recordCounts.analyses)] as unknown as [
            string,
            string,
          ],
          ["total_rankings", String(packageData.metadata.recordCounts.rankings)] as unknown as [
            string,
            string,
          ],
          [
            "partial_extraction_warning",
            packageData.metadata.partialExtractionWarning ?? "",
          ] as unknown as [string, string],
        ] as unknown as Record<string, unknown>[],
      ),
    );

    return sections.join("\n");
  }

  generateJson(
    run: DiscoveryRun,
    packageData: ExportPackage,
    scopeConfig: ExportScopeConfig,
  ): string {
    const json = buildJsonExport(packageData.exportId, run, scopeConfig, packageData);
    return JSON.stringify(json, null, 2);
  }
}
