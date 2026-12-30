import { NextFunction, Request, Response } from "express";
import { sendSafeError } from "./httpErrors";

/**
 * Wraps an async handler registered directly on the app.
 *
 * Express does not await these, so a rejection escapes into process-level `unhandledRejection`
 * handling: the worker survives, but the request itself is never answered and the caller hangs until
 * it times out. Both Redis clients carry a ~2s commandTimeout that rejects rather than queueing, so
 * this is reachable from an ordinary cache blip, not just from a bug.
 *
 * The dynamic Router in index.ts already does this for the routes it owns; handlers registered with
 * an explicit app.<verb>() need it applied at the call site.
 */
export function asyncRoute(handler: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, _next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch((err) => {
      // Keeps this shape: callers of these routes branch on `success`.
      sendSafeError(res, `asyncRoute:${req.path}`, err, { method: req.method }, (status) => ({
        success: false,
        error: status
      }));
    });
  };
}
