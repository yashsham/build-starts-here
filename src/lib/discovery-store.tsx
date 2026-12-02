import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { discoveryService } from "@/lib/discovery-api";
import {
  parseDatasetFile,
  type DiscoveryDataset,
  type DiscoveryRun,
  type SourceType,
} from "@/lib/discovery-model";

interface DiscoveryStoreValue {
  uploadedData: DiscoveryDataset | null;
  uploadedFileName: string | null;
  runs: DiscoveryRun[];
  activeRun: DiscoveryRun | null;
  importFile: (name: string, contents: string) => DiscoveryDataset;
  startRun: (input: { phrase: string; source: SourceType; sourceUrls: string[] }) => DiscoveryRun;
  setActiveRun: (runId: string) => void;
  clearSession: () => void;
}

const DiscoveryStoreContext = createContext<DiscoveryStoreValue | null>(null);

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

  const importFile = useCallback((name: string, contents: string) => {
    const parsed = parseDatasetFile(name, contents);
    setUploadedData(parsed);
    setUploadedFileName(name);
    return parsed;
  }, []);

  const startRun = useCallback(
    (input: { phrase: string; source: SourceType; sourceUrls: string[] }) => {
      const run = discoveryService.createRun({
        ...input,
        dataset: input.source === "uploaded-dataset" ? uploadedData : null,
      });
      setRuns((current) => [run, ...current]);
      setActiveRunId(run.id);
      return run;
    },
    [uploadedData],
  );

  const setActiveRun = useCallback((runId: string) => setActiveRunId(runId), []);
  const clearSession = useCallback(() => {
    setUploadedData(null);
    setUploadedFileName(null);
    setRuns([]);
    setActiveRunId(null);
  }, []);

  const activeRun = runs.find((run) => run.id === activeRunId) ?? runs[0] ?? null;
  const value = useMemo(
    () => ({
      uploadedData,
      uploadedFileName,
      runs,
      activeRun,
      importFile,
      startRun,
      setActiveRun,
      clearSession,
    }),
    [
      uploadedData,
      uploadedFileName,
      runs,
      activeRun,
      importFile,
      startRun,
      setActiveRun,
      clearSession,
    ],
  );

  return <DiscoveryStoreContext.Provider value={value}>{children}</DiscoveryStoreContext.Provider>;
}

export function useDiscoveryStore(): DiscoveryStoreValue {
  const store = useContext(DiscoveryStoreContext);
  if (!store) throw new Error("DiscoveryStoreProvider is missing from the app root.");
  return store;
}
