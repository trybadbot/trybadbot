import { STATUS_CODES } from "http";
import { Prisma } from "@prisma/client";
import Logger from "@ayanaware/logger";
import { Request, Response, NextFunction } from "express";

// Deliberately built on @ayanaware/logger directly rather than base/logger: this module is the last
// thing standing between a thrown error and the caller, so it must stay loadable without configs and
// without any client that opens a socket.
const logger = Logger.get("HttpErrors");

// P2024 is the pool, not the network: every connection this worker is allowed is busy. It belongs
// here because the caller cannot reach the database either way, and because the pool is now bounded
// (_utils/prismaUrl.ts) it is the likelier of the two — classified as a client error it would answer
// 500 and stay out of the availability alerting the bound exists to make legible.
const UNREACHABLE_DB_CODES = new Set(["P1001", "P1002", "P1017", "P2024"]);

/** True when the failure is the database being unreachable rather than anything the caller did.
 *  Connectivity surfaces as an initialization error before a pool exists, and as one of the P100x
 *  request codes once it does. */
export function isDatabaseUnreachable(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) return true;

  return error instanceof Prisma.PrismaClientKnownRequestError && UNREACHABLE_DB_CODES.has(error.code);
}

/** A database outage is not a client error: 5xx keeps it inside alerting, and 503 keeps the dashboard
 *  from treating it as an expired session and logging the user out. Middleware further up (body
 *  parsing, uploads) attaches its own 4xx status, which must survive — but only a status this server
 *  chose may pass through. `status`/`statusCode` are also where axios and Stripe put the *upstream*
 *  response code, and answering a PayPal 401 with 401 logs the dashboard user out over someone else's
 *  outage. http-errors, which those middlewares build on, marks its own statuses `expose`. */
export function statusForError(error: any): number {
  if (isDatabaseUnreachable(error)) return 503;

  const status = Number(error?.status ?? error?.statusCode);
  if (error?.expose === true && Number.isInteger(status) && status >= 400 && status <= 499) return status;

  return 500;
}

/** Fixed strings, never derived from the error. Prisma spells its failures out in full — the database
 *  host and port, the container path of the caller, the line of source that issued the query — and
 *  Express's default handler serialises `err.stack` into the response body whenever NODE_ENV is
 *  anything other than "production", which is the state a container inherits unless someone sets it. */
export function publicMessageFor(status: number): string {
  if (status === 503) return "Service temporarily unavailable";
  if (status === 500) return "Internal error";

  return STATUS_CODES[status] ?? "Internal error";
}

/** Everything the response deliberately withholds. Exported so the split between what an operator
 *  gets and what a caller gets is verifiable. */
export function formatErrorForLog(error: any): string {
  if (error instanceof Error) return error.stack || `${error.name}: ${error.message}`;

  return String(error);
}

/** The full technical detail, server-side only. Sentry's CaptureConsoleIntegration is wired to
 *  console.error, so route-level reporting stays where it is; this is the structured log an operator
 *  greps when a caller reports a 503. */
export function logInternalError(scope: string, error: any, context: Record<string, unknown> = {}): void {
  // Context values are route params and query strings — caller-controlled, and Express has already
  // URL-decoded them, so a `%0A` arrives here as a real newline and would forge a second log line.
  const where = Object.entries(context)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${key}=${String(value).replace(/[\r\n]+/g, " ")}`)
    .join(" ");

  const prefix = isDatabaseUnreachable(error) ? "database unreachable" : "unhandled failure";

  logger.error(`[${scope}] ${prefix}${where ? ` (${where})` : ""}: ${formatErrorForLog(error)}`);
}

/** Logs everything, answers with nothing. `body` overrides the default payload for callers that
 *  already have a response contract to keep. */
export function sendSafeError(
  res: Response,
  scope: string,
  error: any,
  context: Record<string, unknown> = {},
  body?: (status: number) => unknown
): void {
  logInternalError(scope, error, context);

  if (res.headersSent) return;

  const status = statusForError(error);
  res.status(status).json(body ? body(status) : { error: publicMessageFor(status) });
}

/** Terminal Express error handler. Must be registered after every route: without it Express falls
 *  through to finalhandler, which renders the error message and stack as HTML.
 *
 *  A response that has already begun is handed back to Express on purpose. finalhandler is the only
 *  thing that can end one — it destroys the socket — and swallowing the error here instead left the
 *  request hanging until the proxy's idle timeout reaped it. */
export function errorHandler(error: any, req: Request, res: Response, next: NextFunction): void {
  logInternalError("express", error, { method: req.method, path: req.path });

  if (res.headersSent) return next(error);

  const status = statusForError(error);
  res.status(status).json({ error: publicMessageFor(status) });
}
