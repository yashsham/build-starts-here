import { createApiApp } from "@/server/app";
import { loadConfig, type AppConfig } from "@/server/config/env";
import { createContainer, type ContainerOverrides } from "@/server/container";
import type { DependencyHealth, SupabaseGateway } from "@/server/domain/interfaces/services";
import { FixedClock } from "@/server/utils/clock";
import { NoopLogger } from "@/server/utils/logger";

export const TEST_TIMESTAMP = "2026-12-01T00:00:00.000Z";

export function testConfig(env: Record<string, string> = {}): AppConfig {
  const baseConfig = loadConfig(
    {
      APP_ENV: "test",
      APP_VERSION: "0.0.0-test",
      REQUEST_TIMEOUT_MS: "5000",
      ...env,
    },
    { includeProcessEnv: false },
  );
  // Enable skipJwtVerification for tests (uses mock JWT tokens)
  return {
    ...baseConfig,
    skipJwtVerification: true,
  } as AppConfig;
}

export function fakeSupabase(
  options: {
    configured?: boolean;
    health?: () => Promise<DependencyHealth>;
    rest?: <T>(path: string, init: unknown) => Promise<T>;
    restWithMeta?: <T>(path: string, init: unknown) => Promise<{ data: T; headers: Headers }>;
  } = {},
): SupabaseGateway {
  const configured = options.configured ?? false;

  // Default mock run id used for discovery run create/save responses.
  const MOCK_RUN_ID = "mock-discovery-run-id";

  return {
    configured,
    async health() {
      if (options.health) return options.health();
      return {
        name: "supabase",
        status: configured ? "ok" : "not_configured",
        configured,
        required: false,
        latencyMs: 1,
        message: null,
      };
    },
    async rest<T>(_path: string, _init: unknown): Promise<T> {
      if (options.rest) return options.rest(_path, _init);
      // Default: successful no-op for writes (e.g. upsertMany).
      return undefined as unknown as T;
    },
    async restWithMeta<T>(_path: string, _init: unknown): Promise<{ data: T; headers: Headers }> {
      if (options.restWithMeta) {
        return options.restWithMeta(_path, _init);
      }
      const path = String(_path);
      const init = _init as { method?: string; body?: unknown } | undefined;
      const method = init?.method?.toUpperCase() ?? "GET";

      // Discovery run create (POST) returns a row so the repository can read the id.
      if (path.startsWith("discovery_runs") && method === "POST") {
        return {
          data: [{ id: MOCK_RUN_ID }] as unknown as T[],
          headers: new Headers(),
        } as unknown as { data: T; headers: Headers };
      }

      // Discovery run save/update (PATCH) returns the updated row.
      if (path.startsWith("discovery_runs") && method === "PATCH") {
        return {
          data: [{ id: MOCK_RUN_ID }] as unknown as T[],
          headers: new Headers(),
        } as unknown as { data: T; headers: Headers };
      }

      // Default: empty result set.
      return {
        data: [] as unknown as T,
        headers: new Headers(),
      } as unknown as { data: T; headers: Headers };
    },
  };
}

export function testApp(
  config: AppConfig = testConfig(),
  overrides: ContainerOverrides = {},
): ReturnType<typeof createApiApp> {
  const container = createContainer(config, {
    logger: new NoopLogger(),
    clock: new FixedClock(new Date(TEST_TIMESTAMP)),
    ...overrides,
  });
  return createApiApp(container);
}

export function json<T>(response: Response): Promise<T> {
  return response.json() as Promise<T>;
}
