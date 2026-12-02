import type { AppConfig } from "../config/env";
import type { Clock, DependencyHealth, SupabaseGateway } from "../domain/interfaces/services";
import { withTimeout } from "../utils/retry";

export type HealthStatus = "ok" | "degraded" | "unhealthy";

export interface HealthReport {
  status: HealthStatus;
  checks: DependencyHealth[];
  version: string;
  environment: string;
  timestamp: string;
}

/**
 * Health is intentionally dependency-aware:
 * - a required dependency failure makes the service unhealthy (HTTP 503);
 * - an optional dependency failure degrades the service but keeps it usable;
 * - disabled optional providers are reported, not treated as failures.
 */
export class HealthService {
  constructor(
    private readonly config: AppConfig,
    private readonly supabase: SupabaseGateway,
    private readonly clock: Clock,
  ) {}

  async check(): Promise<HealthReport> {
    const checks: DependencyHealth[] = [
      {
        name: "configuration",
        status: "ok",
        configured: true,
        required: true,
        latencyMs: null,
        message: null,
      },
    ];

    checks.push(await this.checkSupabase());
    checks.push(this.checkAiProvider("ai.groq", this.config.ai.groq.enabled));
    checks.push(this.checkAiProvider("ai.nvidia", this.config.ai.nvidia.enabled));

    const failedRequired = checks.some((check) => check.required && check.status === "error");
    const failedOptional = checks.some((check) => !check.required && check.status === "error");

    const status: HealthStatus = failedRequired ? "unhealthy" : failedOptional ? "degraded" : "ok";

    return {
      status,
      checks,
      version: this.config.appVersion,
      environment: this.config.appEnv,
      timestamp: this.clock.nowIso(),
    };
  }

  private async checkSupabase(): Promise<DependencyHealth> {
    if (!this.config.supabase) {
      return {
        name: "supabase",
        status: "not_configured",
        configured: false,
        required: false,
        latencyMs: null,
        message: "Supabase is not configured.",
      };
    }

    const required = this.config.appEnv === "production";

    try {
      const result = await withTimeout(
        () => this.supabase.health(),
        this.config.requestTimeoutMs,
        "Supabase health check timed out.",
      );
      return { ...result, required };
    } catch {
      return {
        name: "supabase",
        status: "error",
        configured: true,
        required,
        latencyMs: null,
        message: "Supabase health check failed.",
      };
    }
  }

  private checkAiProvider(name: string, configured: boolean): DependencyHealth {
    return {
      name,
      status: configured ? "configured" : "not_configured",
      configured,
      required: false,
      latencyMs: null,
      message: configured ? "Configured; availability is not probed by health." : null,
    };
  }
}
