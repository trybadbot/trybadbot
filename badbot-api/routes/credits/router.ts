import { randomUUID } from "crypto";
import express, { NextFunction, Request, Response, Router } from "express";
import Logger from "@ayanaware/logger";
import type { PrismaClient } from "@prisma/client";
import type Redis from "ioredis";
import { CreditsApiOperation, CreditsApiSettings } from "../../_utils/creditsApiConfig";
import { CreditsApiError, DependencyUnavailableError, errorBody, toCreditsApiError } from "../../_utils/creditsApiErrors";
import {
  applyCreditMutation,
  applyCreditTransfer,
  CreditOperation,
  LEDGER_SYSTEM_ACCOUNT,
  readBalance,
  splitTransfer,
  percentOfFloor,
  TRANSFER_TAX_PERCENT,
} from "../../_utils/creditsLedger";
import { ensureUsers } from "../../_utils/creditsUserProvisioning";
import { logInternalError } from "../../_utils/httpErrors";
import { createCreditsApiMiddleware, creditsApiLocals, CreditsApiLocals } from "../../middlewares/creditsApi";
import {
  AmountRequestSchema,
  MAX_CREDITS,
  parseIdempotencyKey,
  parseOrThrow,
  ResetBalanceQuerySchema,
  SetBalanceSchema,
  TransferRequestSchema,
} from "../../validations/creditsApi";

const logger = Logger.get("CreditsApi");

export interface CreditsApiDeps {
  prisma: PrismaClient;
  redis: Redis;
  /** Clears every cached copy of the user's row — this service's and the bot's — after a change. */
  invalidateUser(userId: string): Promise<void>;
  now(): number;
}

type Handler = (req: Request, res: Response) => Promise<void>;

function handle(fn: Handler) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

function methodNotAllowed(allow: string) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Allow", allow);
    next(new CreditsApiError(405, "method_not_allowed", `This endpoint accepts ${allow}.`));
  };
}

const accountRestricted = () =>
  new CreditsApiError(403, "account_restricted", "This BadBot account is restricted and cannot use the Credits API.");
const userNotFound = () => new CreditsApiError(404, "user_not_found", "The user has no BadBot account.");

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function createCreditsApiRouter(settings: CreditsApiSettings, deps: CreditsApiDeps): Router {
  const mw = createCreditsApiMiddleware(settings, deps);

  /**
   * Called only after an operation found no row, so a user who already has one costs nothing extra.
   * Creates a row with 0 credits for each id that has none; the caller then runs its operation again.
   */
  async function provision(res: Response, userIds: string[]): Promise<void> {
    const locals = creditsApiLocals(res);
    const created = await ensureUsers(deps.prisma, userIds);
    if (created > 0) {
      logger.info(
        `Credits API created ${created} user(s) among ${userIds.join(",")} integration=${locals.key!.integration.name} kid=${locals.key!.kid} request_id=${locals.requestId}`,
      );
    }
  }

  async function getBalance(_req: Request, res: Response) {
    const userId = creditsApiLocals(res).userId!;
    let balance = await readBalance(deps.prisma, userId);
    if (balance.status === "missing") {
      await provision(res, [userId]);
      balance = await readBalance(deps.prisma, userId);
    }
    if (balance.status === "missing") throw userNotFound();
    if (balance.status === "restricted") throw accountRestricted();
    res.json({ user_id: userId, credits: balance.credits });
  }

  async function apply(res: Response, operation: CreditOperation) {
    const locals = creditsApiLocals(res);
    const userId = locals.userId!;
    let outcome = await applyCreditMutation(deps.prisma, { userId, operation });
    if (outcome.status === "missing") {
      await provision(res, [userId]);
      outcome = await applyCreditMutation(deps.prisma, { userId, operation });
    }

    switch (outcome.status) {
      case "applied":
        if (outcome.change !== 0) {
          // The balance moved, so every cached copy of the row is wrong. Best effort — the change has
          // already committed, so a cache outage must not turn it into a failed request.
          await deps
            .invalidateUser(userId)
            .catch((err) => logger.warn(`Cache invalidation failed user=${userId} request_id=${locals.requestId}: ${describe(err)}`));
        }
        res.json({ user_id: userId, credits: outcome.credits, change: outcome.change });
        return;
      case "missing":
        throw userNotFound();
      case "insufficient":
        throw new CreditsApiError(409, "insufficient_credits", "The balance does not cover this deduction.", {
          credits: outcome.credits,
          required: operation.kind === "deduct" ? operation.amount : undefined,
        });
      case "limit":
        throw new CreditsApiError(409, "balance_limit_exceeded", `A balance cannot exceed ${MAX_CREDITS} credits.`, {
          credits: outcome.credits,
          max_credits: MAX_CREDITS,
        });
      case "conflict":
        throw new CreditsApiError(409, "balance_conflict", "The balance is not expected_credits; read it again before retrying.", {
          credits: outcome.credits,
        });
    }
  }

  async function add(req: Request, res: Response) {
    const body = parseOrThrow(AmountRequestSchema, req.body, "body");
    // 5% is withheld from every grant; only the remaining 95% (rounded down) reaches the user.
    const netAmount = percentOfFloor(body.amount, 95);
    await apply(res, { kind: "add", amount: netAmount });
  }

  async function deduct(req: Request, res: Response) {
    const body = parseOrThrow(AmountRequestSchema, req.body, "body");
    await apply(res, { kind: "deduct", amount: body.amount });
  }

  async function setBalance(req: Request, res: Response) {
    const body = parseOrThrow(SetBalanceSchema, req.body, "body");
    await apply(res, { kind: "set", credits: body.credits, expected: body.expected_credits });
  }

  async function resetBalance(req: Request, res: Response) {
    const query = parseOrThrow(ResetBalanceQuerySchema, req.query, "query");
    await apply(res, { kind: "reset", expected: query.expected_credits });
  }

  async function transfer(req: Request, res: Response) {
    const idempotencyKey = parseIdempotencyKey(req.headers["idempotency-key"]);
    const body = parseOrThrow(TransferRequestSchema, req.body, "body");
    const locals = creditsApiLocals(res);
    const integration = locals.key!.integration.name;

    // BadBot's own account is the other side of every system row (see requireUser), so it can be neither.
    const system = [
      ["from_user_id", body.from_user_id],
      ["to_user_id", body.to_user_id],
    ].find(([, id]) => id === LEDGER_SYSTEM_ACCOUNT);
    if (system) {
      throw new CreditsApiError(400, "invalid_request", "The request body is invalid.", {
        details: [{ field: system[0], issue: "must not be BadBot's own account" }],
      });
    }
    // Below 2 credits the whole amount is tax: the sender would pay and the recipient receive nothing.
    if (splitTransfer(body.amount).received < 1) {
      throw new CreditsApiError(400, "invalid_request", "The request body is invalid.", {
        details: [{ field: "amount", issue: `must leave at least 1 credit after the ${TRANSFER_TAX_PERCENT}% tax` }],
      });
    }

    await mw.limitUsers(res, [body.from_user_id, body.to_user_id]);
    const request = {
      fromUserId: body.from_user_id,
      toUserId: body.to_user_id,
      amount: body.amount,
      integration,
      reason: body.reason ?? null,
      idempotencyKey,
    };
    let outcome = await applyCreditTransfer(deps.prisma, request);
    if (outcome.status === "missing") {
      // Both ids: the ledger stops at the first missing one, and the other may be missing too.
      await provision(res, [body.from_user_id, body.to_user_id]);
      outcome = await applyCreditTransfer(deps.prisma, request);
    }

    switch (outcome.status) {
      case "applied": {
        // Best effort and repeated on a replay, exactly as in apply().
        for (const id of [body.from_user_id, body.to_user_id]) {
          await deps
            .invalidateUser(id)
            .catch((err) => logger.warn(`Cache invalidation failed user=${id} request_id=${locals.requestId}: ${describe(err)}`));
        }
        if (!outcome.replayed) {
          logger.info(
            `Credits API transfer from=${body.from_user_id} to=${body.to_user_id} integration=${integration} kid=${locals.key!.kid} amount=${outcome.transfer.amount} tax=${outcome.transfer.tax} transaction=${outcome.transfer.id} request_id=${locals.requestId}`,
          );
        }
        if (outcome.replayed) res.setHeader("Idempotent-Replayed", "true");
        res.json({
          transaction: outcome.transfer,
          from: { user_id: body.from_user_id, credits: outcome.fromCredits },
          to: { user_id: body.to_user_id, credits: outcome.toCredits },
          idempotent_replay: outcome.replayed,
        });
        return;
      }
      case "missing":
        throw new CreditsApiError(404, "user_not_found", "The user has no BadBot account.", { user_id: outcome.userId });
      case "restricted":
        throw new CreditsApiError(
          403,
          "account_restricted",
          "This BadBot account is restricted and cannot use the Credits API.",
          { user_id: outcome.userId },
        );
      case "insufficient":
        throw new CreditsApiError(409, "insufficient_credits", "The sender's balance does not cover this transfer.", {
          credits: outcome.credits,
          required: body.amount,
        });
      case "limit":
        throw new CreditsApiError(409, "balance_limit_exceeded", `A balance cannot exceed ${MAX_CREDITS} credits.`, {
          credits: outcome.credits,
          max_credits: MAX_CREDITS,
        });
      case "idempotency_mismatch":
        throw new CreditsApiError(409, "idempotency_key_reused", "This Idempotency-Key was already used for a different request.");
    }
  }

  const permitted = (operation: CreditsApiOperation) => [mw.allow(operation), mw.requireUser, mw.limitUserRequests];
  const router = express.Router();

  router.use(mw.requestContext, mw.requireEnabled, mw.requireApiKey, mw.limitKeyRequests);

  router
    .route("/users/:user_id/balance")
    .get(...permitted("read"), handle(getBalance))
    .put(...permitted("set"), handle(setBalance))
    .delete(...permitted("reset"), handle(resetBalance))
    .all(methodNotAllowed("GET, PUT, DELETE"));

  router.route("/users/:user_id/balance/add").post(...permitted("add"), handle(add)).all(methodNotAllowed("POST"));
  router.route("/users/:user_id/balance/deduct").post(...permitted("deduct"), handle(deduct)).all(methodNotAllowed("POST"));

  router.route("/transfers").post(mw.allow("transfer"), handle(transfer)).all(methodNotAllowed("POST"));

  // Nothing under the prefix may fall through to the legacy catch-all routes in index.ts.
  router.use((_req, _res, next) => next(new CreditsApiError(404, "not_found", "There is no such Credits API endpoint.")));

  return router;
}

/**
 * Terminal handler for the Credits API prefix, mounted beside the router. Body-parser failures reach it
 * too: they happen before the router runs, so they arrive without a request id and get one here.
 */
export function creditsApiErrorHandler(err: unknown, req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) return next(err);

  const locals = res.locals.creditsApi as CreditsApiLocals | undefined;
  const requestId = locals?.requestId ?? randomUUID();
  if (!locals) {
    res.setHeader("X-Request-Id", requestId);
    res.setHeader("Cache-Control", "no-store");
  }

  const apiError = toCreditsApiError(err);
  if (apiError.status >= 500 && !(err instanceof CreditsApiError)) {
    const dependency = err instanceof DependencyUnavailableError ? err : null;
    logInternalError(dependency ? `credits-api:${dependency.dependency}` : "credits-api", dependency ? dependency.cause : err, {
      method: req.method,
      path: req.path,
      request_id: requestId,
    });
  }

  for (const [name, value] of Object.entries(apiError.headers)) res.setHeader(name, value);
  res.status(apiError.status).json(errorBody(apiError, requestId));
}
