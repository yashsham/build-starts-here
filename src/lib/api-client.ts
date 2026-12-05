/**
 * Live API client — browser-safe adapter for the EDXSO backend.
 *
 * The browser never imports from `src/server/**`. It talks to the Hono API
 * over `/api/v1` using the current Supabase session token, so every backend
 * call is authenticated and scoped to the signed-in user's workspace.
 *
 * When the backend is unreachable (offline demo, no session, API down) the
 * caller can fall back to the local demo adapter in `@/lib/discovery-api`.
 */

import { getSupabaseClient } from "@/lib/supabase-client";

const API_BASE_URL = (import.meta.env["VITE_API_BASE_URL"] ?? "").replace(/\/+$/, "");

export interface ApiErrorDetail {
  path: string;
  message: string;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];

  constructor(status: number, code: string, message: string, details: ApiErrorDetail[] = []) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface ApiEnvelope<T> {
  data: T;
  meta?: { requestId?: string; timestamp?: string };
  error?: { code?: string; message?: string; details?: ApiErrorDetail[] };
}

async function sessionToken(): Promise<string | null> {
  try {
    const supabase = getSupabaseClient();
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Performs an authenticated request against the backend API.
 * Throws `ApiRequestError` for any non-2xx response.
 */
export async function apiRequest<T>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  const token = await sessionToken();
  const headers: Record<string, string> = {
    accept: "application/json",
    ...(init.headers ?? {}),
  };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (token) headers["authorization"] = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
      method: init.method ?? "GET",
      headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch (error) {
    throw new ApiRequestError(
      0,
      "NETWORK_ERROR",
      error instanceof Error ? error.message : "The API is unreachable.",
    );
  }

  const text = await response.text();
  let payload: ApiEnvelope<T> | null = null;
  if (text) {
    try {
      payload = JSON.parse(text) as ApiEnvelope<T>;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      payload?.error?.code ?? "REQUEST_FAILED",
      payload?.error?.message ?? `Request failed with status ${response.status}.`,
      payload?.error?.details ?? [],
    );
  }

  return (payload?.data ?? (undefined as unknown as T)) as T;
}

// ---------------------------------------------------------------------------
// Response shapes (mirrors the backend controllers)
// ---------------------------------------------------------------------------

export interface ApiPost {
  providerPostId: string;
  url: string | null;
  authorName: string | null;
  authorProfileUrl: string | null;
  publishedAt: string | null;
  snippet: string | null;
  matchedPhrase: string | null;
  relevanceStatus: string;
}

export interface CreateRunResponse {
  runId: string;
  phrase: string;
  sourceId: string;
  targetCount: number;
  actualCount: number;
  completionStatus: string;
  reason: string | null;
  posts: ApiPost[];
  warnings: string[];
}

export interface ExtractCommentersResponse {
  runId: string;
  status: string;
  counts?: { posts?: number; commenters?: number; relationships?: number };
  warnings?: string[];
}

export interface ApiCommenter {
  id: string;
  identityKey: string;
  canonicalProfileUrl: string | null;
  displayName: string | null;
  headline: string | null;
  currentRole: string | null;
  organization: string | null;
  location: string | null;
  associatedPosts: Array<{ postId: string; postUrl: string | null }>;
}

export interface CommentersResponse {
  runId: string;
  uniqueCommenterCount: number;
  commenters: ApiCommenter[];
}

export interface AnalysisResponse {
  runId?: string;
  analysed?: number;
  failed?: number;
  skipped?: number;
  provider?: string | null;
  modelId?: string | null;
}

export interface ResultItem {
  commenterId: string;
  overallScore: number;
  relevanceCategory: string;
  confidence: string | null;
  explanation: { summary: string | null };
}

export interface ResultsResponse {
  runId: string;
  items: ResultItem[];
  message?: string;
}

export interface RunSummary {
  id: string;
  phrase: string;
  sourceId: string;
  status: string;
  createdAt: string;
  counts: { posts: number; commenters: number; relationships: number };
}

export interface RunsResponse {
  runs: RunSummary[];
}

export interface ExportResponse {
  exportId: string;
  format: string;
  status: string;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export const discoveryApi = {
  createRun(input: {
    phrase: string;
    source: string;
    requestedPostLimit?: number;
    postUrls?: string[];
  }): Promise<CreateRunResponse> {
    return apiRequest<CreateRunResponse>("/discovery", { method: "POST", body: input });
  },

  extractCommenters(runId: string): Promise<ExtractCommentersResponse> {
    return apiRequest<ExtractCommentersResponse>(`/discovery/${runId}/commenters/extract`, {
      method: "POST",
      body: {},
    });
  },

  listCommenters(runId: string): Promise<CommentersResponse> {
    return apiRequest<CommentersResponse>(`/discovery/${runId}/commenters?limit=500`);
  },

  analyseProfiles(runId: string): Promise<AnalysisResponse> {
    return apiRequest<AnalysisResponse>(`/discovery/${runId}/analyse`, {
      method: "POST",
      body: {},
    });
  },

  getResults(runId: string): Promise<ResultsResponse> {
    return apiRequest<ResultsResponse>(`/discovery/${runId}/results`);
  },

  listRuns(): Promise<RunsResponse> {
    return apiRequest<RunsResponse>("/discovery?limit=25");
  },

  createExport(
    runId: string,
    format: "csv" | "json",
    scope: Record<string, unknown>,
  ): Promise<ExportResponse> {
    return apiRequest<ExportResponse>(`/discovery/${runId}/export`, {
      method: "POST",
      body: { format, scope },
    });
  },
};
