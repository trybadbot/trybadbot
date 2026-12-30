import { Prisma } from "@prisma/client";
import { isDatabaseUnreachable } from "./httpErrors";

export type CreditsApiErrorCode =
  | "invalid_request"
  | "invalid_json"
  | "payload_too_large"
  | "idempotency_key_required"
  | "invalid_idempotency_key"
  | "invalid_api_key"
  | "operation_not_allowed"
  | "account_restricted"
  | "user_not_found"
  | "not_found"
  | "method_not_allowed"
  | "insufficient_credits"
  | "balance_conflict"
  | "balance_limit_exceeded"
  | "idempotency_key_reused"
  | "rate_limited"
  | "credits_api_disabled"
  | "service_unavailable"
  | "internal_error";

/** A failure with a documented status and code. `message` is fixed text, never derived from a cause. */
export class CreditsApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: CreditsApiErrorCode,
    message: string,
    readonly extra: Record<string, unknown> = {},
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = "CreditsApiError";
  }
}

/** Redis failed underneath a request. Answers 503; `cause` is for the log, never the caller. */
export class DependencyUnavailableError extends Error {
  constructor(
    readonly dependency: "redis",
    readonly cause: unknown,
  ) {
    super(`${dependency} unavailable`);
    this.name = "DependencyUnavailableError";
  }
}

export function errorBody(err: CreditsApiError, requestId: string) {
  return { error: { code: err.code, message: err.message, ...err.extra, request_id: requestId } };
}

export function serviceUnavailable(message = "A dependency of the Credits API is unavailable; retry shortly.", retryAfterSeconds = 1) {
  return new CreditsApiError(503, "service_unavailable", message, {}, { "Retry-After": String(retryAfterSeconds) });
}

// The interactive transaction timed out or was closed (P2028), or Postgres aborted it over a write
// conflict or deadlock (P2034). Nothing was committed in either case, so the whole request is safe to
// retry — which is what a 503 with Retry-After tells the caller.
const RETRYABLE_TRANSACTION_CODES = new Set(["P2028", "P2034"]);

/** Postgres refused to keep waiting for a balance row another transaction holds (`lock_timeout`). */
function isLockTimeout(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2010" &&
    (error.meta as { code?: unknown } | undefined)?.code === "55P03"
  );
}

/** Maps anything thrown on a Credits API path to the documented error, without carrying its text. */
export function toCreditsApiError(error: unknown): CreditsApiError {
  if (error instanceof CreditsApiError) return error;
  // Express could not percent-decode a path parameter. It marks the error 400 but not `expose`, so
  // without this a malformed URL would answer 500 and be logged as a server failure.
  if (error instanceof URIError) return new CreditsApiError(400, "invalid_request", "The request path is invalid.");

  const err = error as { type?: unknown; status?: unknown; statusCode?: unknown; expose?: unknown } | null | undefined;
  if (err?.type === "entity.parse.failed") return new CreditsApiError(400, "invalid_json", "The request body is not valid JSON.");
  const status = Number(err?.status ?? err?.statusCode);
  if (err?.type === "entity.too.large" || (err?.expose === true && status === 413)) {
    return new CreditsApiError(413, "payload_too_large", "The request body is too large.");
  }

  if (err?.expose === true && Number.isInteger(status) && status >= 400 && status <= 499) {
    return new CreditsApiError(status, "invalid_request", "The request could not be read.");
  }

  if (
    error instanceof DependencyUnavailableError ||
    isDatabaseUnreachable(error) ||
    (error instanceof Prisma.PrismaClientKnownRequestError && RETRYABLE_TRANSACTION_CODES.has(error.code)) ||
    isLockTimeout(error)
  ) {
    return serviceUnavailable();
  }

  return new CreditsApiError(500, "internal_error", "Internal error.");
}
