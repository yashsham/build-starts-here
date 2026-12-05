import { z } from "zod";

import { ConfigurationError, type ErrorDetail } from "../utils/errors";

export type AppEnvironment = "development" | "test" | "production";
export type DiscoveryProviderMode = "none" | "demo" | "upload" | "licensed";

export interface SupabaseConfig {
  url: string;
  publishableKey: string | null;
  serviceRoleKey: string | null;
}

export interface AiProviderConfig {
  enabled: boolean;
  apiKey: string | null;
  baseUrl: string;
  model: string;
}

export interface AiConfig {
  groq: AiProviderConfig;
  nvidia: AiProviderConfig;
  embedding: {
    enabled: boolean;
    providerId: string | null;
    modelId: string | null;
    baseUrl: string | null;
    dimensions: number | null;
    apiKey: string | null;
  };
  gatewayUrl: string | null;
  gatewayToken: string | null;
}

export interface LangSmithConfig {
  endpoint: string;
  apiKey: string | null;
  projectName: string;
  enabled: boolean;
}

export interface LicensedProviderConfig {
  enabled: boolean;
  providerId: string;
  baseUrl: string;
  apiKey: string;
}

export interface ProviderConfig {
  discovery: DiscoveryProviderMode;
  licensed: LicensedProviderConfig | null;
}

export interface AppConfig {
  appEnv: AppEnvironment;
  appVersion: string;
  requestTimeoutMs: number;
  defaultWorkspaceId: string;
  supabase: SupabaseConfig | null;
  ai: AiConfig;
  langsmith: LangSmithConfig;
  /** Browser origins allowed to call the API. `"*"` allows any origin. */
  corsOrigins: string[];
  providers: ProviderConfig;
  skipJwtVerification?: boolean;
}

export interface ConfigSummary {
  appEnv: AppEnvironment;
  appVersion: string;
  requestTimeoutMs: number;
  defaultWorkspaceId: string;
  supabase: {
    configured: boolean;
    host: string | null;
    hasPublishableKey: boolean;
    hasServiceRoleKey: boolean;
  };
  ai: {
    groq: { configured: boolean; model: string };
    nvidia: { configured: boolean; model: string };
    gatewayConfigured: boolean;
  };
  langsmith: {
    enabled: boolean;
    projectName: string;
  };
  providers: {
    discovery: DiscoveryProviderMode;
    licensedConfigured: boolean;
  };
}

/**
 * Environment names only. Values are never written to source control or docs.
 * `SUPABASE_ANON_KEY` is accepted as a legacy alias for the publishable key.
 */
export const CONFIG_ENV_KEYS = [
  "APP_ENV",
  "APP_VERSION",
  "REQUEST_TIMEOUT_MS",
  "DEFAULT_WORKSPACE_ID",
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "GROQ_API_KEY",
  "GROQ_BASE_URL",
  "GROQ_MODEL",
  "NVIDIA_API_KEY",
  "NVIDIA_BASE_URL",
  "NVIDIA_MODEL",
  "AI_GATEWAY_URL",
  "AI_GATEWAY_TOKEN",
  "LANGSMITH_ENDPOINT",
  "LANGSMITH_API_KEY",
  "LANGSMITH_PROJECT",
  "CORS_ORIGINS",
  "DISCOVERY_PROVIDER",
  "LICENSED_PROVIDER_ID",
  "LICENSED_PROVIDER_BASE_URL",
  "LICENSED_PROVIDER_API_KEY",
  "EMBEDDING_PROVIDER_ID",
  "EMBEDDING_MODEL_ID",
  "EMBEDDING_BASE_URL",
  "EMBEDDING_DIMENSIONS",
  "EMBEDDING_API_KEY",
] as const;

const envSchema = z.object({
  APP_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_VERSION: z.string().min(1).default("0.1.0"),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(25_000).default(10_000),
  DEFAULT_WORKSPACE_ID: z.string().min(1).default("default"),

  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(20).optional(),
  SUPABASE_ANON_KEY: z.string().min(20).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),

  GROQ_API_KEY: z.string().min(1).optional(),
  GROQ_BASE_URL: z.string().url().default("https://api.groq.com/openai/v1"),
  GROQ_MODEL: z.string().min(1).default("openai/gpt-oss-20b"),

  NVIDIA_API_KEY: z.string().min(1).optional(),
  NVIDIA_BASE_URL: z.string().url().default("https://integrate.api.nvidia.com/v1"),
  NVIDIA_MODEL: z.string().min(1).default("nvidia/nemotron-3.5-bolt-e4b"),

  EMBEDDING_PROVIDER_ID: z.string().min(1).optional(),
  EMBEDDING_MODEL_ID: z.string().min(1).optional(),
  EMBEDDING_BASE_URL: z.string().url().optional(),
  EMBEDDING_DIMENSIONS: z.string().optional(),
  EMBEDDING_API_KEY: z.string().min(1).optional(),

  AI_GATEWAY_URL: z.string().url().optional(),
  AI_GATEWAY_TOKEN: z.string().min(1).optional(),

  LANGSMITH_ENDPOINT: z.string().url().default("https://api.smith.langchain.com"),
  LANGSMITH_API_KEY: z.string().min(1).optional(),
  LANGSMITH_PROJECT: z.string().min(1).default("linkedinedxso"),

  CORS_ORIGINS: z.string().default("http://localhost:5173"),

  DISCOVERY_PROVIDER: z.enum(["none", "demo", "upload", "licensed"]).default("none"),
  LICENSED_PROVIDER_ID: z.string().min(1).optional(),
  LICENSED_PROVIDER_BASE_URL: z.string().url().optional(),
  LICENSED_PROVIDER_API_KEY: z.string().min(1).optional(),
});

type ParsedEnv = z.infer<typeof envSchema>;

function readProcessEnv(): Record<string, string> {
  const runtime = globalThis as {
    process?: { env?: Record<string, string | undefined> };
  };
  const env = runtime.process?.env;
  if (!env) return {};

  const output: Record<string, string> = {};
  for (const key of CONFIG_ENV_KEYS) {
    const value = env[key];
    if (typeof value === "string" && value.trim().length > 0) {
      output[key] = value.trim();
    }
  }
  return output;
}

/**
 * Cloudflare bindings take precedence over local `process.env` values. The
 * fallback exists so `vite dev` and Vitest can read shell-provided variables;
 * in Workers, `process.env` is empty under `nodejs_compat`.
 */
function collectEnv(bindings: unknown, includeProcessEnv: boolean): Record<string, string> {
  const output = includeProcessEnv ? readProcessEnv() : {};

  if (bindings && typeof bindings === "object") {
    for (const key of CONFIG_ENV_KEYS) {
      const value = (bindings as Record<string, unknown>)[key];
      if (typeof value === "string" && value.trim().length > 0) {
        output[key] = value.trim();
      }
    }
  }

  return output;
}

function toErrorDetails(error: z.ZodError): ErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.join(".") : "env",
    message: issue.message,
  }));
}

function crossFieldIssues(data: ParsedEnv): ErrorDetail[] {
  const issues: ErrorDetail[] = [];
  const hasSupabaseUrl = Boolean(data.SUPABASE_URL);
  const publishableKey = data.SUPABASE_PUBLISHABLE_KEY ?? data.SUPABASE_ANON_KEY;
  const hasPublishableKey = Boolean(publishableKey);
  const hasServiceRoleKey = Boolean(data.SUPABASE_SERVICE_ROLE_KEY);

  if (!hasSupabaseUrl && hasPublishableKey) {
    issues.push({
      path: "SUPABASE_URL",
      message: "SUPABASE_URL is required when a Supabase publishable key is set.",
    });
  }
  if (!hasSupabaseUrl && hasServiceRoleKey) {
    issues.push({
      path: "SUPABASE_URL",
      message: "SUPABASE_URL is required when a Supabase service-role key is set.",
    });
  }
  if (hasSupabaseUrl && !hasPublishableKey && !hasServiceRoleKey) {
    issues.push({
      path: "SUPABASE_PUBLISHABLE_KEY",
      message: "Set SUPABASE_PUBLISHABLE_KEY or SUPABASE_SERVICE_ROLE_KEY with SUPABASE_URL.",
    });
  }

  if (data.APP_ENV === "production") {
    if (!hasSupabaseUrl) {
      issues.push({
        path: "SUPABASE_URL",
        message: "SUPABASE_URL is required in production.",
      });
    }
    if (!hasServiceRoleKey) {
      issues.push({
        path: "SUPABASE_SERVICE_ROLE_KEY",
        message: "SUPABASE_SERVICE_ROLE_KEY is required in production.",
      });
    }
  }

  const licensedFields = [
    data.LICENSED_PROVIDER_ID,
    data.LICENSED_PROVIDER_BASE_URL,
    data.LICENSED_PROVIDER_API_KEY,
  ];
  const anyLicensedField = licensedFields.some(Boolean);
  const allLicensedFields = licensedFields.every(Boolean);

  if (data.DISCOVERY_PROVIDER === "licensed" && !allLicensedFields) {
    if (!data.LICENSED_PROVIDER_ID) {
      issues.push({
        path: "LICENSED_PROVIDER_ID",
        message: "LICENSED_PROVIDER_ID is required for the licensed provider mode.",
      });
    }
    if (!data.LICENSED_PROVIDER_BASE_URL) {
      issues.push({
        path: "LICENSED_PROVIDER_BASE_URL",
        message: "LICENSED_PROVIDER_BASE_URL is required for the licensed provider mode.",
      });
    }
    if (!data.LICENSED_PROVIDER_API_KEY) {
      issues.push({
        path: "LICENSED_PROVIDER_API_KEY",
        message: "LICENSED_PROVIDER_API_KEY is required for the licensed provider mode.",
      });
    }
  } else if (anyLicensedField && !allLicensedFields) {
    issues.push({
      path: "LICENSED_PROVIDER_ID",
      message: "Provide all licensed-provider fields together, or none of them.",
    });
  }

  return issues;
}

/**
 * Validates configuration at the server boundary.
 *
 * Mandatory rules:
 * - production requires Supabase URL and service-role key.
 * - a Supabase key without a URL is rejected.
 * - licensed provider mode requires its full configuration.
 *
 * Optional AI providers simply stay disabled when keys are absent.
 */
export interface LoadConfigOptions {
  /** Disable the local `process.env` fallback for deterministic tests. */
  includeProcessEnv?: boolean;
}

export function loadConfig(bindings?: unknown, options: LoadConfigOptions = {}): AppConfig {
  const raw = collectEnv(bindings, options.includeProcessEnv ?? true);
  const parsed = envSchema.safeParse(raw);

  if (!parsed.success) {
    throw new ConfigurationError("Server configuration is invalid.", toErrorDetails(parsed.error));
  }

  const issues = crossFieldIssues(parsed.data);
  if (issues.length > 0) {
    throw new ConfigurationError("Server configuration is invalid.", issues);
  }

  const data = parsed.data;
  const publishableKey = data.SUPABASE_PUBLISHABLE_KEY ?? data.SUPABASE_ANON_KEY ?? null;

  const licensedProvider: LicensedProviderConfig | null =
    data.LICENSED_PROVIDER_ID && data.LICENSED_PROVIDER_BASE_URL && data.LICENSED_PROVIDER_API_KEY
      ? {
          enabled: data.DISCOVERY_PROVIDER === "licensed",
          providerId: data.LICENSED_PROVIDER_ID,
          baseUrl: data.LICENSED_PROVIDER_BASE_URL,
          apiKey: data.LICENSED_PROVIDER_API_KEY,
        }
      : null;

  return {
    appEnv: data.APP_ENV,
    appVersion: data.APP_VERSION,
    requestTimeoutMs: data.REQUEST_TIMEOUT_MS,
    defaultWorkspaceId: data.DEFAULT_WORKSPACE_ID,
    supabase: data.SUPABASE_URL
      ? {
          url: data.SUPABASE_URL,
          publishableKey,
          serviceRoleKey: data.SUPABASE_SERVICE_ROLE_KEY ?? null,
        }
      : null,
    ai: {
      groq: {
        enabled: Boolean(data.GROQ_API_KEY),
        apiKey: data.GROQ_API_KEY ?? null,
        baseUrl: data.GROQ_BASE_URL,
        model: data.GROQ_MODEL,
      },
      nvidia: {
        enabled: Boolean(data.NVIDIA_API_KEY),
        apiKey: data.NVIDIA_API_KEY ?? null,
        baseUrl: data.NVIDIA_BASE_URL,
        model: data.NVIDIA_MODEL,
      },
      embedding: {
        enabled: Boolean(data.NVIDIA_API_KEY && data.EMBEDDING_MODEL_ID),
        providerId: data.EMBEDDING_PROVIDER_ID ?? null,
        modelId: data.EMBEDDING_MODEL_ID ?? null,
        baseUrl: data.EMBEDDING_BASE_URL ?? null,
        dimensions: data.EMBEDDING_DIMENSIONS ? Number(data.EMBEDDING_DIMENSIONS) : null,
        apiKey: data.EMBEDDING_API_KEY ?? null,
      },
      gatewayUrl: data.AI_GATEWAY_URL ?? null,
      gatewayToken: data.AI_GATEWAY_TOKEN ?? null,
    },
    langsmith: {
      endpoint: data.LANGSMITH_ENDPOINT,
      apiKey: data.LANGSMITH_API_KEY ?? null,
      projectName: data.LANGSMITH_PROJECT,
      enabled: Boolean(data.LANGSMITH_API_KEY),
    },
    corsOrigins: data.CORS_ORIGINS.split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    providers: {
      discovery: data.DISCOVERY_PROVIDER,
      licensed: licensedProvider,
    },
  };
}

/**
 * Safe, non-secret view of configuration for health and diagnostics.
 * Never add apiKey, serviceRoleKey or gatewayToken to this object.
 */
export function describeConfig(config: AppConfig): ConfigSummary {
  let supabaseHost: string | null = null;
  if (config.supabase) {
    try {
      supabaseHost = new URL(config.supabase.url).host;
    } catch {
      supabaseHost = null;
    }
  }

  return {
    appEnv: config.appEnv,
    appVersion: config.appVersion,
    requestTimeoutMs: config.requestTimeoutMs,
    defaultWorkspaceId: config.defaultWorkspaceId,
    supabase: {
      configured: config.supabase !== null,
      host: supabaseHost,
      hasPublishableKey: Boolean(config.supabase?.publishableKey),
      hasServiceRoleKey: Boolean(config.supabase?.serviceRoleKey),
    },
    ai: {
      groq: { configured: config.ai.groq.enabled, model: config.ai.groq.model },
      nvidia: { configured: config.ai.nvidia.enabled, model: config.ai.nvidia.model },
      gatewayConfigured: Boolean(config.ai.gatewayUrl),
    },
    langsmith: {
      enabled: config.langsmith.enabled,
      projectName: config.langsmith.projectName,
    },
    providers: {
      discovery: config.providers.discovery,
      licensedConfigured: config.providers.licensed !== null,
    },
  };
}
