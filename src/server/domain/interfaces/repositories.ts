import type {
  CommenterProfile,
  DataSource,
  DiscoveredPost,
  DiscoveryRun,
  PostCommenterRelationship,
  ProfileAnalysis,
  RelevanceScore,
} from "../entities";
import type { Paginated, PaginationParams } from "../value-objects/pagination";

/**
 * Repository methods are asynchronous because the production implementation
 * talks to Supabase over HTTPS. None of these interfaces may leak provider or
 * database details into the application layer.
 */
export interface DiscoveryRunRepository {
  create(run: DiscoveryRun): Promise<DiscoveryRun>;
  save(run: DiscoveryRun): Promise<DiscoveryRun>;
  findById(id: string): Promise<DiscoveryRun | null>;
  listByWorkspace(
    workspaceId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<DiscoveryRun>>;
}

export interface DiscoveredPostRepository {
  upsertMany(posts: readonly DiscoveredPost[]): Promise<void>;
  listByRun(runId: string, pagination: PaginationParams): Promise<Paginated<DiscoveredPost>>;
  countByRun(runId: string): Promise<number>;
}

export interface CommenterProfileRepository {
  /**
   * Upserts by (workspaceId, identityKey). Implementations must preserve
   * existing non-null facts and must not touch relationship rows.
   */
  upsert(profile: CommenterProfile): Promise<CommenterProfile>;
  /**
   * Batch upserts by (workspaceId, identityKey). Existing non-null facts are
   * preserved; relationship rows are never touched. Returns the persisted
   * profiles in the same order as the input.
   */
  upsertMany(profiles: readonly CommenterProfile[]): Promise<CommenterProfile[]>;
  findById(id: string): Promise<CommenterProfile | null>;
  findByRun(runId: string, pagination: PaginationParams): Promise<Paginated<CommenterProfile>>;
}

export interface PostCommenterRelationshipRepository {
  /**
   * Idempotent on (postId, commenterId). Returns inserted/skipped counts so
   * callers can report deduplication without deleting existing links.
   */
  createManyIfAbsent(
    relationships: readonly PostCommenterRelationship[],
  ): Promise<{ inserted: number; skipped: number }>;
  listByRun(
    runId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<PostCommenterRelationship>>;
  listByPost(
    postId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<PostCommenterRelationship>>;
  listByCommenter(
    commenterId: string,
    pagination: PaginationParams,
  ): Promise<Paginated<PostCommenterRelationship>>;
}

export interface ProfileAnalysisRepository {
  save(analysis: ProfileAnalysis): Promise<ProfileAnalysis>;
  listByRun(runId: string, pagination: PaginationParams): Promise<Paginated<ProfileAnalysis>>;
  findByRunAndCommenter(runId: string, commenterId: string): Promise<ProfileAnalysis | null>;
}

export interface RelevanceScoreRepository {
  save(score: RelevanceScore): Promise<RelevanceScore>;
  listByRun(runId: string, pagination: PaginationParams): Promise<Paginated<RelevanceScore>>;
  findByRunAndCommenter(runId: string, commenterId: string): Promise<RelevanceScore | null>;
}

export interface ExportRecord {
  id: string;
  discoveryRunId: string;
  exportFormat: string;
  exportStatus: string;
  requestedBy: string | null;
  requestedAt: string;
  completedAt: string | null;
  metadata: Record<string, unknown>;
  errorSummary: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExportRepository {
  create(exportRecord: ExportRecord): Promise<ExportRecord>;
  findById(id: string): Promise<ExportRecord | null>;
  listByRun(runId: string, pagination: PaginationParams): Promise<Paginated<ExportRecord>>;
  updateStatus(
    id: string,
    status: string,
    errorSummary: Record<string, unknown> | null,
  ): Promise<ExportRecord>;
}

export interface DataSourceRepository {
  list(pagination: PaginationParams): Promise<Paginated<DataSource>>;
  findById(id: string): Promise<DataSource | null>;
}
