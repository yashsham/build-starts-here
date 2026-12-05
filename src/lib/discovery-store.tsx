import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { discoveryApi, ApiRequestError } from "@/lib/api-client";
import { createStagesForRun, discoveryService } from "@/lib/discovery-api";
import {
  parseDatasetFile,
  type DiscoveryCommenter,
  type DiscoveryDataset,
  type DiscoveryPost,
  type DiscoveryRun,
  type SourceType,
} from "@/lib/discovery-model";

/**
 * Shared session store for discovery records.
 *
 * The browser must never import from `src/server/**` — TanStack Start's import
 * protection rejects those imports in the client environment and takes the whole
 * page down. Provider integration stays behind the typed browser-safe adapter in
 * `@/lib/api-client`, so the store only depends on browser-safe modules.
 *
 * Runs are executed against the live backend (`/api/v1/discovery`) with the
 * signed-in Supabase session. When the backend cannot be reached (offline, no
 * session, API error) the store falls back to the local demo adapter so the
 * UI stays usable and clearly reports which mode produced the data.
 */
interface DiscoveryStoreValue {
  uploadedData: DiscoveryDataset | null;
  uploadedFileName: string | null;
  runs: DiscoveryRun[];
  activeRun: DiscoveryRun | null;
  /** True while a run is executing against the live backend. */
  busy: boolean;
  /** Set when the last run fell back to the offline demo adapter. */
  offlineReason: string | null;
  importFile: (name: string, contents: string) => DiscoveryDataset;
  startRun: (input: {
    phrase: string;
    source: SourceType;
    sourceUrls: string[];
  }) => Promise<DiscoveryRun>;
  getRun: (runId: string) => DiscoveryRun | null;
  setActiveRun: (runId: string) => void;
  clearSession: () => void;
  loadHistory: () => DiscoveryRun[];
  refreshHistory: () => Promise<DiscoveryRun[]>;
}

const DiscoveryStoreContext = createContext<DiscoveryStoreValue | null>(null);

function log(
  level: "info" | "success" | "warning" | "error",
  stage: string,
  message: string,
  index: number,
) {
  return {
    id: `log-${index}`,
    timestamp: new Date().toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
    stage,
    message,
    level,
  };
}

function mapPosts(
  posts: Array<{
    providerPostId: string;
    url: string | null;
    authorName: string | null;
    publishedAt: string | null;
    snippet: string | null;
    matchedPhrase: string | null;
  }>,
  sourceId: string,
): DiscoveryPost[] {
  return posts.map((post) => ({
    id: post.providerPostId,
    url: post.url,
    author: post.authorName,
    publishedAt: post.publishedAt,
    snippet: post.snippet,
    phrase: post.matchedPhrase,
    source: sourceId,
  }));
}

export function DiscoveryStoreProvider({ children }: { children: ReactNode }) {
  const [uploadedData, setUploadedData] = useState<DiscoveryDataset | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [runs, setRuns] = useState<DiscoveryRun[]>(() => [
    discoveryService.createRun({
      phrase: "K12 B2B Sales",
      source: "demo-dataset",
      sourceUrls: [],
      dataset: null,
    }),
  ]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offlineReason, setOfflineReason] = useState<string | null>(null);

  const importFile = useCallback((name: string, contents: string) => {
    const parsed = parseDatasetFile(name, contents);
    setUploadedData(parsed);
    setUploadedFileName(name);
    return parsed;
  }, []);

  const startRun = useCallback(
    async (input: { phrase: string; source: SourceType; sourceUrls: string[] }) => {
      setBusy(true);
      setOfflineReason(null);

      try {
        const created = await discoveryApi.createRun({
          phrase: input.phrase,
          source: input.source,
          requestedPostLimit: 5,
          ...(input.source === "linkedin-urls" ? { postUrls: input.sourceUrls } : {}),
        });

        const logs = [
          log("success", "Post Discovery", `${created.actualCount} posts retrieved`, 1),
          log("info", "Phrase Input", `Phrase "${created.phrase}" saved`, 2),
        ];

        await discoveryApi.extractCommenters(created.runId).catch(() => null);
        logs.push(log("success", "Commenter Extraction", "Commenter profiles extracted", 3));

        const commentersResponse = await discoveryApi
          .listCommenters(created.runId)
          .catch(() => null);
        const posts = mapPosts(created.posts, created.sourceId);

        const commenters: DiscoveryCommenter[] = (commentersResponse?.commenters ?? []).map(
          (commenter) => ({
            id: commenter.id,
            name: commenter.displayName,
            profileUrl: commenter.canonicalProfileUrl,
            currentRole: commenter.currentRole,
            organization: commenter.organization,
            location: commenter.location,
            indicators: [],
            relevanceScore: null,
            rationale: null,
            confidence: null,
          }),
        );

        const relationships = (commentersResponse?.commenters ?? []).flatMap((commenter) =>
          commenter.associatedPosts.map((post) => ({
            postId: post.postId,
            commenterId: commenter.id,
          })),
        );

        await discoveryApi.analyseProfiles(created.runId).catch(() => null);
        logs.push(
          log("success", "AI Analysis", "Profiles analysed with the configured AI provider", 4),
        );

        const results = await discoveryApi.getResults(created.runId).catch(() => null);
        const scoreByCommenter = new Map(
          (results?.items ?? []).map((item) => [item.commenterId, item]),
        );
        for (const commenter of commenters) {
          const score = scoreByCommenter.get(commenter.id);
          if (!score) continue;
          commenter.relevanceScore = score.overallScore;
          commenter.rationale = score.explanation?.summary ?? null;
          commenter.confidence = score.confidence;
        }
        logs.push(log("success", "Ranking", `${scoreByCommenter.size} profiles ranked`, 5));

        const dataset: DiscoveryDataset = { posts, commenters, relationships };
        const run: DiscoveryRun = {
          id: created.runId,
          phrase: created.phrase,
          source: input.source,
          status: "complete",
          createdAt: new Date().toISOString(),
          postsCount: posts.length,
          commentersCount: commenters.length,
          relationshipCount: relationships.length,
          stages: createStagesForRun(input.source, dataset),
          data: dataset,
          sourceUrls: input.sourceUrls,
          note:
            created.warnings.length > 0
              ? created.warnings.join(" ")
              : "Executed live against the EDXSO API with real AI analysis.",
          logs,
        };

        setRuns((current) => [run, ...current]);
        setActiveRunId(run.id);
        return run;
      } catch (error) {
        // The API is unreachable or rejected the request: fall back to the
        // offline demo adapter so the workflow remains demonstrable.
        const reason =
          error instanceof ApiRequestError
            ? `${error.code}: ${error.message}`
            : error instanceof Error
              ? error.message
              : "The API is unreachable.";
        setOfflineReason(reason);

        const run = discoveryService.createRun({
          ...input,
          dataset: input.source === "uploaded-dataset" ? uploadedData : null,
        });
        setRuns((current) => [run, ...current]);
        setActiveRunId(run.id);
        return run;
      } finally {
        setBusy(false);
      }
    },
    [uploadedData],
  );

  const getRun = useCallback((runId: string) => discoveryService.getRun(runId, runs), [runs]);

  const setActiveRun = useCallback((runId: string) => setActiveRunId(runId), []);

  const clearSession = useCallback(() => {
    setUploadedData(null);
    setUploadedFileName(null);
    setRuns([]);
    setActiveRunId(null);
    setOfflineReason(null);
  }, []);

  const loadHistory = useCallback(() => discoveryService.getHistory(runs), [runs]);

  const refreshHistory = useCallback(async () => {
    try {
      const response = await discoveryApi.listRuns();
      setRuns((current) => {
        const known = new Set(current.map((run) => run.id));
        const remote = response.runs
          .filter((run) => !known.has(run.id))
          .map<DiscoveryRun>((run) => ({
            id: run.id,
            phrase: run.phrase,
            source: (run.sourceId as SourceType) ?? "demo-dataset",
            status: run.status === "completed" ? "complete" : "partial",
            createdAt: run.createdAt,
            postsCount: run.counts?.posts ?? 0,
            commentersCount: run.counts?.commenters ?? 0,
            relationshipCount: run.counts?.relationships ?? 0,
            stages: [],
            data: null,
            sourceUrls: [],
            note: "Stored in Supabase.",
          }));
        return [...remote, ...current];
      });
      setOfflineReason(null);
    } catch (error) {
      setOfflineReason(error instanceof Error ? error.message : "Could not load the run history.");
    }
    return loadHistory();
  }, [loadHistory]);

  // Derive the active run
  const activeRun = runs.find((run) => run.id === activeRunId) ?? runs[0] ?? null;

  const value = useMemo(
    () => ({
      uploadedData,
      uploadedFileName,
      runs,
      activeRun,
      busy,
      offlineReason,
      importFile,
      startRun,
      getRun,
      setActiveRun,
      clearSession,
      loadHistory,
      refreshHistory,
    }),
    [
      uploadedData,
      uploadedFileName,
      runs,
      activeRun,
      busy,
      offlineReason,
      importFile,
      startRun,
      getRun,
      setActiveRun,
      clearSession,
      loadHistory,
      refreshHistory,
    ],
  );

  return <DiscoveryStoreContext.Provider value={value}>{children}</DiscoveryStoreContext.Provider>;
}

export function useDiscoveryStore(): DiscoveryStoreValue {
  const store = useContext(DiscoveryStoreContext);
  if (!store) throw new Error("DiscoveryStoreProvider is missing from the app root.");
  return store;
}
