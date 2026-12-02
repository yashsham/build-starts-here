import type { LogFields, Logger } from "../domain/interfaces/services";

type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const SENSITIVE_KEY_PATTERN =
  /(authorization|api[-_]?key|token|secret|password|service[-_]?role|publishable[-_]?key)/i;

const REDACTED = "[REDACTED]";

/**
 * Redacts known-sensitive keys recursively. Logging is deliberately shallow:
 * request bodies and headers are never passed to the logger by the framework.
 */
function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[TRUNCATED]";
  if (Array.isArray(value)) return value.slice(0, 20).map((entry) => redact(entry, depth + 1));
  if (value === null || typeof value !== "object") return value;

  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    output[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redact(entry, depth + 1);
  }
  return output;
}

export class JsonLogger implements Logger {
  private readonly bindings: LogFields;
  private readonly sink: Pick<Console, "log" | "warn" | "error">;
  private readonly minLevel: LogLevel;

  constructor(
    bindings: LogFields = {},
    sink: Pick<Console, "log" | "warn" | "error"> = console,
    minLevel: LogLevel = "info",
  ) {
    this.bindings = bindings;
    this.sink = sink;
    this.minLevel = minLevel;
  }

  child(bindings: LogFields): Logger {
    return new JsonLogger({ ...this.bindings, ...bindings }, this.sink, this.minLevel);
  }

  debug(event: string, fields: LogFields = {}): void {
    this.write("debug", event, fields);
  }

  info(event: string, fields: LogFields = {}): void {
    this.write("info", event, fields);
  }

  warn(event: string, fields: LogFields = {}): void {
    this.write("warn", event, fields);
  }

  error(event: string, fields: LogFields = {}): void {
    this.write("error", event, fields);
  }

  private write(level: LogLevel, event: string, fields: LogFields): void {
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[this.minLevel]) return;

    const payload = {
      ...this.bindings,
      ...(redact(fields) as Record<string, unknown>),
      timestamp: new Date().toISOString(),
      level,
      event,
    };
    const line = JSON.stringify(payload);

    if (level === "error") this.sink.error(line);
    else if (level === "warn") this.sink.warn(line);
    else this.sink.log(line);
  }
}

export class NoopLogger implements Logger {
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
  child(): Logger {
    return this;
  }
}
