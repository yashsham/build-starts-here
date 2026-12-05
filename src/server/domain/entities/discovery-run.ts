export type DiscoveryRunStatus =
  "queued" | "running" | "completed" | "partial" | "failed" | "blocked";

export interface DiscoveryRunCounts {
  posts: number;
  commenters: number;
  relationships: number;
}

export interface DiscoveryRunError {
  code: string;
  message: string;
}

/**
 * A single execution of the discovery pipeline for one phrase and one source.
 * Counts are denormalised for list views; authoritative records live in the
 * related post, commenter and relationship repositories.
 */
export interface DiscoveryRun {
  id: string;
  workspaceId: string;
  /** Owner of the run; `null` for runs created without an authenticated user. */
  userId?: string | null;
  phrase: string;
  sourceId: string;
  status: DiscoveryRunStatus;
  requestedPostLimit: number;
  counts: DiscoveryRunCounts;
  error: DiscoveryRunError | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}
