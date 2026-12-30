import { randomUUID } from "crypto";
import { redis } from "../base/redis";

// BYOT state that has no column in the production `premium` table. The schema is deliberately left
// untouched, so the two values the design wanted as columns live here instead:
//
//   token_status  — mostly DERIVED from columns that do exist; only the states that cannot be
//                   inferred from a row are stored, as short-lived Redis overrides.
//   grace_until   — a Redis key with a TTL. Its PRESENCE means "still inside the grace window",
//                   which is exactly what a TTL expresses, so no timestamp is stored at all.
//
// Mirrored in badbot-bot/base/premium_state.ts. The key names and the derivation MUST match, or the
// two services will disagree about the same subscription.

// `botid` is NOT NULL in production, but a subscription exists from the moment it is paid for —
// before any customer bot is known. Pending rows therefore carry a sentinel. Real Discord ids are
// numeric snowflakes, so a prefixed UUID can never collide with one, and it satisfies @unique.
export const PENDING_BOTID_PREFIX = "pending-";
export const newPendingBotid = () => `${PENDING_BOTID_PREFIX}${randomUUID()}`;
export const isPendingBotid = (botid: string | null | undefined): boolean =>
  !botid || botid.startsWith(PENDING_BOTID_PREFIX);

export type TokenStatus =
  | "pending_token"
  | "active"
  | "awaiting_guild"
  | "ambiguous_guild"
  | "intents_missing"
  | "invalid"
  | "rebinding";

// Only these need storing — the rest fall out of the row itself.
const OVERRIDE_TTL_SECONDS: Record<string, number> = {
  invalid: 30 * 24 * 60 * 60,
  intents_missing: 30 * 24 * 60 * 60,
  ambiguous_guild: 30 * 24 * 60 * 60,
  // The move-server window is 10 minutes (billing/invite.ts); a slightly longer TTL means a stuck
  // marker expires on its own rather than blocking guildCreate binding forever.
  rebinding: 15 * 60,
};

export const PREMIUM_GRACE_PERIOD_SECONDS = 7 * 24 * 60 * 60;

const statusKey = (n: number) => `premium:token_status:${n}`;
const graceKey = (n: number) => `premium:grace:${n}`;

export interface PremiumStateRow {
  botid?: string | null;
  token?: string | null;
  serverid?: string | null;
  /** Optional: callers that do not select it keep the pre-entitlement behaviour. */
  end?: Date | string | null;
}

export function deriveTokenStatus(row: PremiumStateRow): TokenStatus {
  if (isPendingBotid(row.botid) || !row.token) return "pending_token";
  // A retained token with no live entitlement is a lapsed subscription, not a bot waiting to be
  // invited somewhere. Release deliberately keeps `token` and `botid` while nulling `serverid`, so
  // without this a released row derived `awaiting_guild` and the dashboard told an expired customer
  // to invite their bot to a server instead of to renew. It also covers the window between the
  // entitlement lapsing and the 12-hourly check_end cron actually releasing the row.
  if (row.end !== undefined && (!row.end || new Date(row.end) <= new Date())) return "pending_token";
  if (!row.serverid) return "awaiting_guild";
  return "active";
}

export async function getTokenStatus(n: number, row: PremiumStateRow): Promise<TokenStatus> {
  const derived = deriveTokenStatus(row);

  try {
    const override = await redis.get(statusKey(n));
    // A row that derives to pending_token can still legitimately be `invalid` or `intents_missing`:
    // ##dev audit and the 4004/4014 handler both clear the token and then record WHY. Discarding the
    // override there left the customer with a generic "add your bot token" and no idea it was revoked.
    if (override && (derived !== "pending_token" || override === "invalid" || override === "intents_missing")) {
      return override as TokenStatus;
    }
  } catch {
    // Redis is best-effort here — a derived status is always better than failing the request.
  }
  return derived;
}

// Bulk form for list endpoints: one MGET instead of one GET per subscription. Same semantics as
// getTokenStatus, including letting an `invalid` / `intents_missing` override survive a row that
// derives to pending_token.
export async function getTokenStatuses<T extends PremiumStateRow & { n: number }>(
  rows: T[]
): Promise<Map<number, TokenStatus>> {
  const out = new Map<number, TokenStatus>();
  for (const row of rows) out.set(row.n, deriveTokenStatus(row));
  if (rows.length === 0) return out;

  try {
    const values = await redis.mget(rows.map((r) => statusKey(r.n)));
    rows.forEach((row, i) => {
      const override = values[i];
      if (!override) return;
      const derived = out.get(row.n);
      if (derived !== "pending_token" || override === "invalid" || override === "intents_missing") {
        out.set(row.n, override as TokenStatus);
      }
    });
  } catch {
    // Derived statuses are already in the map; a Redis failure just means no overrides applied.
  }
  return out;
}

export async function setTokenStatus(n: number, status: TokenStatus): Promise<void> {
  const ttl = OVERRIDE_TTL_SECONDS[status];
  try {
    if (!ttl) await redis.del(statusKey(n));
    else await redis.set(statusKey(n), status, "EX", ttl);
  } catch {
    /* non-fatal: the derived status remains correct for every non-exceptional case */
  }
}

export const clearTokenStatus = (n: number) => setTokenStatus(n, "active");

export async function startGrace(n: number): Promise<void> {
  try {
    await redis.set(graceKey(n), "1", "EX", PREMIUM_GRACE_PERIOD_SECONDS);
  } catch {
    /* non-fatal: a missing key means "grace over", which purges the token — the safe direction */
  }
}

// Absence is treated as "grace has ended", so a lost Redis key purges a stored token early rather
// than retaining a customer credential indefinitely. Losing a week of convenience beats holding a
// secret we said we would delete.
export async function isInGrace(n: number): Promise<boolean> {
  try {
    return (await redis.exists(graceKey(n))) === 1;
  } catch {
    return false;
  }
}

export async function clearGrace(n: number): Promise<void> {
  try {
    await redis.del(graceKey(n));
  } catch {
    /* non-fatal */
  }
}
