export interface Clock {
  now(): Date;
  nowIso(): string;
}

export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
  child(bindings: LogFields): Logger;
}

export type DependencyStatus = "ok" | "degraded" | "error" | "configured" | "not_configured";

export interface DependencyHealth {
  name: string;
  status: DependencyStatus;
  configured: boolean;
  required: boolean;
  latencyMs: number | null;
  message: string | null;
}

export interface SupabaseRequestInit {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: Record<string, string>;
  body?: unknown;
  headers?: Record<string, string>;
  prefer?: string;
}

/**
 * Thin, fetch-based PostgREST gateway. Workers cannot use a raw Postgres
 * driver, so all persistence goes through HTTPS.
 */
export interface GatewayResponse<T> {
  data: T;
  headers: Headers;
}

export interface SupabaseGateway {
  readonly configured: boolean;
  health(): Promise<DependencyHealth>;
  rest<T>(path: string, init?: SupabaseRequestInit): Promise<T>;
  /**
   * Like `rest`, but exposes the raw headers so repositories can read
   * PostgREST's `Content-Range` header for exact pagination totals.
   */
  restWithMeta<T>(path: string, init?: SupabaseRequestInit): Promise<GatewayResponse<T>>;
}
