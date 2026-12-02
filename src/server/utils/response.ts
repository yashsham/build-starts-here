import type { PaginationMeta } from "../domain/value-objects/pagination";
import type { ErrorDetail } from "./errors";

export interface ResponseMeta {
  requestId: string;
  timestamp: string;
  pagination?: PaginationMeta;
}

export interface SuccessBody<T> {
  data: T;
  meta: ResponseMeta;
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details: ErrorDetail[];
  };
  meta: {
    requestId: string;
    timestamp: string;
  };
}

/**
 * Builds the meta object without assigning `undefined` to an optional property
 * (the repository uses exactOptionalPropertyTypes).
 */
export function buildMeta(
  requestId: string,
  timestamp: string,
  pagination?: PaginationMeta,
): ResponseMeta {
  return pagination ? { requestId, timestamp, pagination } : { requestId, timestamp };
}

export function successBody<T>(data: T, meta: ResponseMeta): SuccessBody<T> {
  return { data, meta };
}

export function errorBody(
  code: string,
  message: string,
  requestId: string,
  timestamp: string,
  details: ErrorDetail[] = [],
): ErrorBody {
  return {
    error: { code, message, details },
    meta: { requestId, timestamp },
  };
}
