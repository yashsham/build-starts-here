/**
 * Dependency-free LangSmith tracing client.
 *
 * The client is designed for Cloudflare Workers: it uses the platform fetch
 * implementation, has no Node-only dependencies, and never propagates tracing
 * failures to the caller.
 */

/** A completed LangSmith run that can be recorded by the tracer. */
export interface LangSmithRunInput {
  /** Optional client-generated run id, used to link child runs to a parent. */
  id?: string | null | undefined;
  name: string;
  runType: "llm" | "embedding" | "chain" | "tool";
  inputs: Record<string, unknown>;
  outputs?: Record<string, unknown> | undefined;
  startTime?: number | undefined;
  endTime?: number | undefined;
  error?: Error | null | undefined;
  parentRunId?: string | null | undefined;
  tags?: string[] | undefined;
  metadata?: Record<string, unknown> | undefined;
  projectName?: string | null | undefined;
}

/** Configuration for the dependency-free LangSmith client. */
export interface LangSmithTracerOptions {
  endpoint?: string | null | undefined;
  apiKey?: string | null | undefined;
  projectName?: string | null | undefined;
  timeoutMs?: number | undefined;
  fetchImpl?: typeof fetch | undefined;
}

const DEFAULT_ENDPOINT = "https://api.smith.langchain.com";
const DEFAULT_PROJECT_NAME = "linkedinedxso";
const DEFAULT_TIMEOUT_MS = 5000;

/** Removes a trailing slash so endpoint joining is predictable. */
function normaliseEndpoint(endpoint: string): string {
  return endpoint.replace(/\/+$/, "");
}

/** Converts an epoch timestamp to an ISO string, falling back to the current time. */
function toIsoTimestamp(timestamp: number | undefined): string {
  if (timestamp === undefined || !Number.isFinite(timestamp)) {
    return new Date().toISOString();
  }

  try {
    return new Date(timestamp).toISOString();
  } catch {
    return new Date().toISOString();
  }
}

/**
 * Records completed runs in LangSmith without affecting application results.
 *
 * Tracing is enabled only when an API key is configured. Failed trace requests
 * are logged as warnings and swallowed so AI operations remain resilient.
 */
export class LangSmithTracer {
  readonly enabled: boolean;

  private readonly endpoint: string;
  private readonly apiKey: string | null;
  private readonly projectName: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LangSmithTracerOptions = {}) {
    const apiKey = options.apiKey?.trim() || null;
    this.enabled = apiKey !== null;
    this.endpoint = normaliseEndpoint(options.endpoint?.trim() || DEFAULT_ENDPOINT);
    this.apiKey = apiKey;
    this.projectName = options.projectName?.trim() || DEFAULT_PROJECT_NAME;
    this.timeoutMs =
      options.timeoutMs !== undefined && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  /**
   * Records one completed run. This method never throws or rejects, including
   * when the endpoint is unavailable or the request times out.
   */
  async recordRun(run: LangSmithRunInput): Promise<void> {
    if (!this.enabled || !this.apiKey) return;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const endTime = run.endTime ?? Date.now();
      const startTime = run.startTime ?? endTime;
      const projectName = run.projectName?.trim() || this.projectName;
      const body: Record<string, unknown> = {
        id: run.id ?? crypto.randomUUID(),
        name: run.name,
        run_type: run.runType,
        inputs: run.inputs,
        start_time: toIsoTimestamp(startTime),
        end_time: toIsoTimestamp(endTime),
        session_name: projectName,
        project_name: projectName,
      };

      if (run.outputs !== undefined && run.outputs !== null) {
        body["outputs"] = run.outputs;
      }
      if (run.error !== undefined && run.error !== null) {
        body["error"] = run.error.message;
      }
      if (run.parentRunId !== undefined && run.parentRunId !== null) {
        body["parent_run_id"] = run.parentRunId;
      }
      if (run.tags !== undefined && run.tags !== null) {
        body["tags"] = run.tags;
      }
      if (run.metadata !== undefined && run.metadata !== null) {
        body["extra"] = { metadata: run.metadata };
      }

      const response = await this.fetchImpl(`${this.endpoint}/runs`, {
        method: "POST",
        headers: {
          "x-api-key": this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        console.warn(`[LangSmith] Failed to record run (${response.status}).`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[LangSmith] Failed to record run: ${message}`);
    } finally {
      clearTimeout(timeout);
    }
  }
}
