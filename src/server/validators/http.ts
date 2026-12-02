import type { Context } from "hono";
import { z } from "zod";

import type { AppBindings } from "../types/api";
import { ValidationError, type ErrorDetail } from "../utils/errors";

export function formatZodIssues(error: z.ZodError, fallbackPath = "body"): ErrorDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.join(".") : fallbackPath,
    message: issue.message,
  }));
}

/**
 * Parses and validates a JSON request body. The returned value is fully typed;
 * controllers never touch unvalidated input.
 */
export async function parseJson<T>(
  context: Context<AppBindings>,
  schema: z.ZodType<T>,
): Promise<T> {
  let raw: unknown;

  try {
    raw = await context.req.json();
  } catch {
    throw new ValidationError("Request body must be valid JSON.", [
      { path: "body", message: "Expected a JSON object." },
    ]);
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError("Request validation failed.", formatZodIssues(parsed.error));
  }

  return parsed.data;
}

/**
 * Parses query parameters. Hono provides strings; Zod coercions handle
 * numeric pagination fields.
 */
export function parseQuery<T>(context: Context<AppBindings>, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(context.req.query());
  if (!parsed.success) {
    throw new ValidationError("Query validation failed.", formatZodIssues(parsed.error, "query"));
  }
  return parsed.data;
}

export function parseParams<T>(context: Context<AppBindings>, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(context.req.param());
  if (!parsed.success) {
    throw new ValidationError("Path validation failed.", formatZodIssues(parsed.error, "params"));
  }
  return parsed.data;
}
