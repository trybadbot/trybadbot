import type { PrismaClient } from "@prisma/client";
import type Redis from "ioredis";
import { Logger } from "../base/logger";

const logger = Logger.get("SubscriptionGate");

// The legacy dashboard (legacy.probot.io) serves only guilds with a live Prime (Tier 1) or Premium
// (Tier 2) entitlement. Free guilds get this code instead of their settings.
export const SUBSCRIPTION_REQUIRED = "subscription_required";

// Only a positive answer is cached, and briefly: a guild that just bought or bound a subscription must
// not be locked out by a stale "free" answer, and a lapse shows up within a minute.
const ACTIVE_CACHE_SECONDS = 60;
const cacheKey = (guildId: string) => `dashboard_sub_active:${guildId}`;

type GatePrisma = Pick<PrismaClient, "premium" | "prime">;
type GateRedis = Pick<Redis, "get" | "set">;

export interface SubscriptionGateDeps {
  prisma: GatePrisma;
  redis: GateRedis;
  now?: () => Date;
}

/**
 * Whether the guild has an active subscription right now: a `premium` row bound to it (`serverid`) or a
 * `prime` row bound to it (`guild`), with `end` in the future. `botnumber` is deliberately not trusted:
 * nothing in the API resets it to 1 when a subscription lapses. A released Premium row has
 * `serverid: null, end: null` (premiumLifecycle.releasedPremiumData), and an expired Prime row is
 * deleted, so neither matches.
 *
 * Redis failures fall through to the database. Database failures throw: callers must answer with a
 * server error, never with "subscription required".
 */
export function createSubscriptionGate(deps: SubscriptionGateDeps) {
  const now = deps.now ?? (() => new Date());

  return async function hasActiveSubscription(guildId: string): Promise<boolean> {
    if (typeof guildId !== "string" || !/^\d{1,25}$/.test(guildId)) return false;

    try {
      if ((await deps.redis.get(cacheKey(guildId))) === "1") return true;
    } catch (error: any) {
      logger.warn(`Subscription cache read failed for guild ${guildId}: ${error?.message}`);
    }

    const at = now();
    const [premium, prime] = await Promise.all([
      deps.prisma.premium.findFirst({ where: { serverid: guildId, end: { gt: at } }, select: { n: true } }),
      deps.prisma.prime.findFirst({ where: { guild: guildId, end: { gt: at } }, select: { id: true } }),
    ]);
    const active = Boolean(premium || prime);

    if (active) {
      try {
        await deps.redis.set(cacheKey(guildId), "1", "EX", ACTIVE_CACHE_SECONDS);
      } catch (error: any) {
        logger.warn(`Subscription cache write failed for guild ${guildId}: ${error?.message}`);
      }
    }
    return active;
  };
}

export const subscriptionRequiredBody = {
  error: 403,
  code: SUBSCRIPTION_REQUIRED,
  message: "This dashboard is available only to servers with an active Prime or Premium subscription.",
  strings: [SUBSCRIPTION_REQUIRED],
  success: false,
};

let defaultGate: ((guildId: string) => Promise<boolean>) | undefined;

/** The gate wired to the real Postgres and Redis clients, created on first use. */
export async function hasActiveSubscription(guildId: string): Promise<boolean> {
  if (!defaultGate) {
    const [{ prisma }, { redis }] = await Promise.all([import("../base/prisma"), import("../base/redis")]);
    defaultGate = createSubscriptionGate({ prisma, redis });
  }
  return defaultGate(guildId);
}

/**
 * Sends the lock response and returns false when the guild has no active subscription, or a 500 when
 * the check itself fails. Returns true when the request may continue.
 */
export async function ensureActiveSubscription(guildId: string, res: any): Promise<boolean> {
  try {
    if (await hasActiveSubscription(String(guildId ?? ""))) return true;
    res.status(403).json(subscriptionRequiredBody);
    return false;
  } catch (error: any) {
    logger.error(`Subscription check failed for guild ${guildId}: ${error?.message}`);
    res.status(500).json({ error: 500, message: "Internal server error", success: false });
    return false;
  }
}

/** Express middleware for routes with `:guild_id`. Mount it after `guildCheck`. */
export async function requireActiveSubscription(req: any, res: any, next: any) {
  if (await ensureActiveSubscription(req.params.guild_id, res)) next();
}
