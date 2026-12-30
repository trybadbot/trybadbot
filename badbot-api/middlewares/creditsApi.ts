import { randomUUID } from "crypto";
import type { Request, RequestHandler, Response } from "express";
import type Redis from "ioredis";
import Logger from "@ayanaware/logger";
import { CreditsApiKey, CreditsApiOperation, CreditsApiSettings, matchApiKey } from "../_utils/creditsApiConfig";
import { CreditsApiError } from "../_utils/creditsApiErrors";
import { consume } from "../_utils/creditsApiRateLimit";
import { LEDGER_SYSTEM_ACCOUNT } from "../_utils/creditsLedger";
import { parseOrThrow, UserPathSchema } from "../validations/creditsApi";

// @ayanaware/logger directly rather than base/logger, which reads configs at import: the Credits API
// router is built from injected dependencies, and its tests construct it without the environment.
const logger = Logger.get("CreditsApi");

const RATE_WINDOW_SECONDS = 60;
const REJECTED_KEY_REPORT_INTERVAL_MS = 60_000;

/** Which budget a 429 ran out of; carried in the error body as `limit`. */
export type RateLimitName = "key" | "user";

export interface CreditsApiLocals {
  requestId: string;
  /** The API key the request presented, and its integration, once the key has been checked. */
  key?: CreditsApiKey;
  /** The Discord user the request names in its path, once that has been checked. */
  userId?: string;
}

export function creditsApiLocals(res: Response): CreditsApiLocals {
  return res.locals.creditsApi;
}

export function rateLimited(retryAfterSeconds: number, limit: RateLimitName): CreditsApiError {
  return new CreditsApiError(
    429,
    "rate_limited",
    "Too many requests; retry after the number of seconds in Retry-After.",
    { limit, retry_after: retryAfterSeconds },
    { "Retry-After": String(retryAfterSeconds) },
  );
}

/** Logged, never stored or trusted: with `trust proxy` it is whatever the last proxy hop reported. */
function clientIp(req: Request): string {
  return (req.ip || "unknown").replace(/[^a-zA-Z0-9.:_-]/g, "");
}

function asyncMiddleware(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res, next) => {
    fn(req, res).then(() => next(), next);
  };
}

export function createCreditsApiMiddleware(settings: CreditsApiSettings, deps: { redis: Redis; now(): number }) {
  const { redis } = deps;
  let rejectedKeys = 0;
  let lastRejectionReport = -Infinity;

  const requestContext: RequestHandler = (_req, res, next) => {
    const locals: CreditsApiLocals = { requestId: randomUUID() };
    res.locals.creditsApi = locals;
    res.setHeader("X-Request-Id", locals.requestId);
    res.setHeader("Cache-Control", "no-store");
    next();
  };

  const requireEnabled: RequestHandler = (_req, _res, next) => {
    next(settings.enabled ? undefined : new CreditsApiError(503, "credits_api_disabled", "The Credits API is not enabled on this server."));
  };

  // Nothing is stored per rejected key. Keys carry 256 bits, so counting failures buys nothing against
  // guessing, while a Redis write per unauthenticated request would let anyone fill the primary Redis —
  // the one carrying the bot's control bus. Rejections are reported in aggregate instead.
  const requireApiKey: RequestHandler = (req, res, next) => {
    const locals = creditsApiLocals(res);
    const key = matchApiKey(settings, req.headers["x-api-key"]);
    if (key) {
      locals.key = key;
      return next();
    }

    rejectedKeys++;
    const now = deps.now();
    if (now - lastRejectionReport >= REJECTED_KEY_REPORT_INTERVAL_MS) {
      logger.warn(
        `Rejected ${rejectedKeys} request(s) with a missing or invalid API key since the last report; latest from ip=${clientIp(req)} request_id=${locals.requestId}`,
      );
      rejectedKeys = 0;
      lastRejectionReport = now;
    }
    next(new CreditsApiError(401, "invalid_api_key", "The X-API-Key header is missing or is not a valid Credits API key."));
  };

  // Counted before anything else about the request is looked at, so a key spends its budget on every
  // request it signs, including those that turn out to be malformed or refused.
  const limitKeyRequests = asyncMiddleware(async (_req, res) => {
    const kid = creditsApiLocals(res).key!.kid;
    const [perKey] = await consume(
      redis,
      [{ key: `credits_api:rl:key:${kid}`, limit: settings.rateLimitPerKey }],
      RATE_WINDOW_SECONDS,
      deps.now(),
    );
    if (!perKey.allowed) throw rateLimited(perKey.resetSeconds, "key");
  });

  function allow(operation: CreditsApiOperation): RequestHandler {
    return (_req, res, next) => {
      const { integration } = creditsApiLocals(res).key!;
      next(
        integration.operations.includes(operation)
          ? undefined
          : new CreditsApiError(403, "operation_not_allowed", `This integration is not allowed to ${operation} credits.`, { operation }),
      );
    };
  }

  const requireUser: RequestHandler = (req, res, next) => {
    const userId = parseOrThrow(UserPathSchema, req.params, "path").user_id;
    if (userId === LEDGER_SYSTEM_ACCOUNT) {
      throw new CreditsApiError(400, "invalid_request", "The request path is invalid.", {
        details: [{ field: "user_id", issue: "must not be BadBot's own account" }],
      });
    }
    creditsApiLocals(res).userId = userId;
    next();
  };

  // Counts one request against each named user's budget. A transfer names two and spends from both;
  // the headers report the tighter of the two.
  async function limitUsers(res: Response, userIds: string[]): Promise<void> {
    const { key } = creditsApiLocals(res);
    const results = await consume(
      redis,
      userIds.map((id) => ({ key: `credits_api:rl:user:${key!.integration.name}:${id}`, limit: settings.rateLimitPerUser })),
      RATE_WINDOW_SECONDS,
      deps.now(),
    );
    const perUser = results.reduce((tightest, result) => (result.remaining < tightest.remaining ? result : tightest));

    res.setHeader("X-RateLimit-Limit", String(perUser.limit));
    res.setHeader("X-RateLimit-Remaining", String(perUser.remaining));
    res.setHeader("X-RateLimit-Reset", String(perUser.resetSeconds));
    const denied = results.find((result) => !result.allowed);
    if (denied) throw rateLimited(denied.resetSeconds, "user");
  }

  const limitUserRequests = asyncMiddleware((_req, res) => limitUsers(res, [creditsApiLocals(res).userId!]));

  return {
    requestContext,
    requireEnabled,
    requireApiKey,
    limitKeyRequests,
    allow,
    requireUser,
    limitUserRequests,
    limitUsers,
  };
}
