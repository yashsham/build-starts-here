import type {
  DependencyHealth,
  GatewayResponse,
  SupabaseGateway,
  SupabaseRequestInit,
} from "../../domain/interfaces/services";
import type { SupabaseConfig } from "../../config/env";
import { ConfigurationError, DependencyError } from "../../utils/errors";
import { withTimeout } from "../../utils/retry";

interface GatewayOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Minimal PostgREST client. Workers cannot open raw Postgres connections, so
 * every query is an HTTPS request. Repositories will wrap this gateway rather
 * than calling fetch directly.
 */
export class SupabaseRestGateway implements SupabaseGateway {
  readonly configured = true;

  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: SupabaseConfig,
    options: GatewayOptions = {},
  ) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async health(): Promise<DependencyHealth> {
    const key = this.config.publishableKey ?? this.config.serviceRoleKey;
    if (!key) {
      return {
        name: "supabase",
        status: "not_configured",
        configured: false,
        required: false,
        latencyMs: null,
        message: "No Supabase key is configured.",
      };
    }

    const startedAt = Date.now();
    try {
      await this.requestRaw(
        `${this.baseUrl()}/auth/v1/health`,
        {
          method: "GET",
          headers: { apikey: key, Authorization: `Bearer ${key}` },
        },
        "Supabase health check timed out.",
      );

      return {
        name: "supabase",
        status: "ok",
        configured: true,
        required: false,
        latencyMs: Date.now() - startedAt,
        message: null,
      };
    } catch (error) {
      console.error(
        "Supabase health check failed:",
        error instanceof Error ? error.message : String(error),
      );
      return {
        name: "supabase",
        status: "error",
        configured: true,
        required: false,
        latencyMs: Date.now() - startedAt,
        message: "Supabase health check failed.",
      };
    }
  }

  async rest<T>(path: string, init: SupabaseRequestInit = {}): Promise<T> {
    const { data } = await this.restWithMeta<T>(path, init);
    return data;
  }

  async restWithMeta<T>(path: string, init: SupabaseRequestInit = {}): Promise<GatewayResponse<T>> {
    const key = this.config.serviceRoleKey ?? this.config.publishableKey;
    if (!key) {
      throw new ConfigurationError("Supabase credentials are not configured.");
    }

    const url = new URL(`${this.baseUrl()}/rest/v1/${path.replace(/^\/+/, "")}`);
    for (const [name, value] of Object.entries(init.query ?? {})) {
      url.searchParams.set(name, value);
    }

    const headers: Record<string, string> = {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "content-type": "application/json",
      ...init.headers,
    };
    if (init.prefer) headers["Prefer"] = init.prefer;

    return this.requestRawWithMeta(
      url.toString(),
      {
        method: init.method ?? "GET",
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      },
      "Supabase request timed out.",
    );
  }

  private baseUrl(): string {
    return this.config.url.replace(/\/+$/, "");
  }

  private async requestRaw<T>(url: string, init: RequestInit, timeoutMessage: string): Promise<T> {
    const meta = await this.requestRawWithMeta<T>(url, init, timeoutMessage);
    return meta.data;
  }

  private async requestRawWithMeta<T>(
    url: string,
    init: RequestInit,
    timeoutMessage: string,
  ): Promise<GatewayResponse<T>> {
    return withTimeout(
      async (signal) => {
        const httpResponse = await this.fetchImpl(url, { ...init, signal });

        if (!httpResponse.ok) {
          // Deliberately do not include the response body: it may contain data.
          throw new DependencyError(`Supabase request failed with status ${httpResponse.status}.`);
        }

        if (httpResponse.status === 204) {
          return { data: undefined as T, headers: httpResponse.headers };
        }
        const data = (await httpResponse.json()) as T;
        return { data, headers: httpResponse.headers };
      },
      this.timeoutMs,
      timeoutMessage,
    );
  }
}

export class NoopSupabaseGateway implements SupabaseGateway {
  readonly configured = false;

  async health(): Promise<DependencyHealth> {
    return {
      name: "supabase",
      status: "not_configured",
      configured: false,
      required: false,
      latencyMs: null,
      message: "Supabase is not configured.",
    };
  }

  async rest<T>(): Promise<T> {
    throw new ConfigurationError("Supabase is not configured.");
  }

  async restWithMeta<T>(): Promise<GatewayResponse<T>> {
    throw new ConfigurationError("Supabase is not configured.");
  }
}
