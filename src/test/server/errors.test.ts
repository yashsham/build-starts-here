// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  AppError,
  ConfigurationError,
  DependencyError,
  isAppError,
  NotFoundError,
  NotImplementedError,
  TimeoutError,
  ValidationError,
} from "@/server/utils/errors";
import { JsonLogger } from "@/server/utils/logger";

describe("error taxonomy", () => {
  it("exposes 4xx details and hides 5xx details by default", () => {
    const validation = new ValidationError("bad input", [{ path: "phrase", message: "too short" }]);
    expect(validation.status).toBe(400);
    expect(validation.expose).toBe(true);
    expect(validation.details).toHaveLength(1);

    const dependency = new DependencyError("upstream failed");
    expect(dependency.status).toBe(502);
    expect(dependency.expose).toBe(false);
    expect(dependency.details).toEqual([]);
  });

  it("supports the documented status codes", () => {
    expect(new NotFoundError().status).toBe(404);
    expect(new NotImplementedError("later").status).toBe(501);
    expect(new ConfigurationError().status).toBe(503);
    expect(new TimeoutError().status).toBe(504);
  });

  it("narrows unknown errors", () => {
    expect(isAppError(new AppError({ message: "x", status: 500, code: "X" }))).toBe(true);
    expect(isAppError(new Error("x"))).toBe(false);
  });

  it("keeps the original cause for logging", () => {
    const cause = new Error("socket closed");
    const error = new DependencyError("upstream failed", cause);
    expect(error.cause).toBe(cause);
  });
});

describe("structured logging", () => {
  function capture() {
    const lines: string[] = [];
    const logger = new JsonLogger(
      { service: "test" },
      {
        log: (line: string) => lines.push(line),
        warn: (line: string) => lines.push(line),
        error: (line: string) => lines.push(line),
      },
      "debug",
    );
    return { logger, lines };
  }

  it("writes one JSON object per event with bindings", () => {
    const { logger, lines } = capture();
    logger.info("http.request", { status: 200 });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] as string);
    expect(parsed).toMatchObject({
      service: "test",
      level: "info",
      event: "http.request",
      status: 200,
    });
    expect(typeof parsed.timestamp).toBe("string");
  });

  it("redacts sensitive keys at any depth", () => {
    const { logger, lines } = capture();
    logger.error("http.error", {
      authorization: "Bearer secret",
      nested: { apiKey: "secret", serviceRoleKey: "secret", safe: "kept" },
    });

    const line = lines[0] as string;
    expect(line).not.toContain("Bearer secret");
    expect(line).not.toContain('"secret"');
    expect(line).toContain('"safe":"kept"');
    expect(line).toContain("[REDACTED]");
  });

  it("merges child bindings", () => {
    const { logger, lines } = capture();
    logger.child({ requestId: "req_12345678" }).warn("http.error", { code: "X" });

    const parsed = JSON.parse(lines[0] as string);
    expect(parsed).toMatchObject({ requestId: "req_12345678", level: "warn", code: "X" });
  });
});
