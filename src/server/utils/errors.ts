export interface ErrorDetail {
  path: string;
  message: string;
}

export interface AppErrorOptions {
  message: string;
  status: number;
  code: string;
  details?: ErrorDetail[];
  expose?: boolean;
  cause?: unknown;
}

/**
 * Base class for errors that are safe to translate into API responses.
 * `expose` controls whether details reach the client; 5xx errors default to
 * hidden details and are logged server-side instead.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ErrorDetail[];
  readonly expose: boolean;

  constructor(options: AppErrorOptions) {
    super(options.message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.status = options.status;
    this.code = options.code;
    this.details = options.details ?? [];
    this.expose = options.expose ?? options.status < 500;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details: ErrorDetail[] = []) {
    super({ message, status: 400, code: "VALIDATION_ERROR", details, expose: true });
  }
}

export class NotFoundError extends AppError {
  constructor(message = "The requested resource was not found.") {
    super({ message, status: 404, code: "NOT_FOUND", expose: true });
  }
}

export class NotImplementedError extends AppError {
  constructor(message: string, details: ErrorDetail[] = []) {
    super({ message, status: 501, code: "NOT_IMPLEMENTED", details, expose: true });
  }
}

export class ConfigurationError extends AppError {
  constructor(message = "Server configuration is invalid.", details: ErrorDetail[] = []) {
    super({
      message,
      status: 503,
      code: "CONFIGURATION_ERROR",
      details,
      expose: false,
    });
  }
}

export class DependencyError extends AppError {
  constructor(message = "An upstream dependency failed.", cause?: unknown) {
    super({
      message,
      status: 502,
      code: "DEPENDENCY_ERROR",
      expose: false,
      ...(cause === undefined ? {} : { cause }),
    });
  }
}

export class TimeoutError extends AppError {
  constructor(message = "The operation timed out.") {
    super({ message, status: 504, code: "TIMEOUT", expose: true });
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
