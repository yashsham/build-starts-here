import { createApiApp } from "@/server/app";
import { loadConfig, type AppConfig } from "@/server/config/env";
import { createContainer, type ContainerOverrides } from "@/server/container";
import type { DependencyHealth, SupabaseGateway } from "@/server/domain/interfaces/services";
import { FixedClock } from "@/server/utils/clock";
import { NoopLogger } from "@/server/utils/logger";

export const TEST_TIMESTAMP = "2026-12-01T00:00:00.000Z";

export function testConfig(env: Record<string, string> = {}): AppConfig {
  return loadConfig(
    {
      APP_ENV: "test",
      APP_VERSION: "0.0.0-test",
      REQUEST_TIMEOUT_MS: "5000",
      ...env,
    },
    { includeProcessEnv: false },
  );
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
    async rest<T>(): Promise<T> {
      if (options.rest) return options.rest("", {});
      throw new Error("Supabase rest() is not used by these tests.");
    },
    async restWithMeta<T>(): Promise<{ data: T; headers: Headers }> {
      if (options.restWithMeta) {
        return options.restWithMeta("", {});
      }
      throw new Error("Supabase restWithMeta() is not used by these tests.");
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
