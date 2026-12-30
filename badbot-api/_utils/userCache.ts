import { prisma } from "../base/prisma";
import { redis } from "../base/redis";
import { redis_cache } from "../base/redis_cache";
import { Logger } from "../base/logger";
import { withTimeout } from "./withTimeout";

const logger = Logger.get('UserCache');

const USER_CACHE_PREFIX = "user:";

// The cache is an optimisation. It must never be able to make a request slower than not having it,
// so a read that does not answer promptly is abandoned in favour of Postgres. ioredis Cluster keeps
// its own offline queue that commandTimeout does not cover, so a disconnected cache tier otherwise
// parks the command indefinitely and takes the whole request with it.
const CACHE_READ_TIMEOUT_MS = 300;
const CACHE_WRITE_TIMEOUT_MS = 300;

type UpdateableUserFields = {
  name?: string;
  avatar?: string;
  discriminator?: number;
};

/**
 * Reads the cache tier, which is a *separate* (clustered in production) Redis from the primary one.
 * It being unreachable, or holding a corrupt entry, must never turn a healthy user into a lookup
 * failure — both card routes depend on this, so a cache fault used to break /rank and /profile
 * while the rest of the API stayed healthy. Returns undefined to mean "ask Postgres".
 */
async function readCachedUser(cacheKey: string, where: string = "") {
  let cached: string | null;
  try {
    cached = await withTimeout(redis_cache.get(cacheKey), CACHE_READ_TIMEOUT_MS, `cache read ${cacheKey}`);
  } catch (err: any) {
    logger.warn(`[getUser] ${where} stage=cache-read FAILED key=${cacheKey} falling_through_to_postgres error=${err?.message || err}`);
    return undefined;
  }
  if (!cached) return undefined;

  try {
    return JSON.parse(cached);
  } catch (err: any) {
    logger.warn(`[getUser] ${where} stage=cache-read CORRUPT key=${cacheKey} discarding error=${err?.message || err}`);
    await redis_cache.del(cacheKey).catch(() => null);
    return undefined;
  }
}

/** Fire-and-forget: the caller already has the row, so a slow cache write must not delay the reply. */
function writeCachedUser(cacheKey: string, user: unknown, where: string = "") {
  withTimeout(
    redis_cache.set(cacheKey, JSON.stringify(user), "EX", 60 * 60), // 1 hour
    CACHE_WRITE_TIMEOUT_MS,
    `cache write ${cacheKey}`,
  ).catch((err: any) => logger.warn(`[getUser] ${where} stage=cache-write FAILED key=${cacheKey} error=${err?.message || err}`));
}

/**
 * `ctx` carries the caller's guild/request identifiers into these logs. getUser does not otherwise
 * know them, and without the guild id a slow-lookup warning cannot be correlated with the command
 * that triggered it.
 */
export async function getUser(userId: string, ctx: string = "") {
  const cacheKey = USER_CACHE_PREFIX + userId;
  const where = `${ctx} user=${userId}`.trim();

  // Timed separately so a slow lookup names the layer that was slow. "getUser exceeded Xms" alone
  // could not distinguish a stalled cache tier from a stalled database.
  const cacheStarted = Date.now();
  const cached = await readCachedUser(cacheKey, where);
  const cacheMs = Date.now() - cacheStarted;
  if (cached !== undefined) {
    if (cacheMs > 250) logger.warn(`[getUser] ${where} stage=cache-hit cache=${cacheMs}ms`);
    return cached;
  }

  const dbStarted = Date.now();
  // A Postgres failure is a real error and stays one — reporting "user not found" for a DB outage
  // is what made this look like a user-resolution bug.
  const user = await prisma.user.findUnique({ where: { id: userId } })
    .catch((err: any) => {
      logger.error(`[getUser] ${where} stage=postgres FAILED cache=${cacheMs}ms db=${Date.now() - dbStarted}ms error=${err?.message || err}`);
      throw err;
    });
  const dbMs = Date.now() - dbStarted;

  if (cacheMs + dbMs > 500) logger.warn(`[getUser] ${where} stage=slow cache=${cacheMs}ms db=${dbMs}ms row=${user ? "found" : "none"}`);
  if (user) writeCachedUser(cacheKey, user, where);

  return user;
}

export async function getUsersByIds(userIds: string[]) {
  const uniqueIds = [...new Set(userIds)];
  const results: Record<string, any> = {};
  const missingIds: string[] = [];

  await Promise.all(uniqueIds.map(async (id) => {
    const cached = await readCachedUser(USER_CACHE_PREFIX + id, `user=${id}`);
    if (cached !== undefined) {
      results[id] = cached;
    } else {
      missingIds.push(id);
    }
  }));

  if (missingIds.length > 0) {
    const dbUsers = await prisma.user.findMany({
      where: { id: { in: missingIds } }
    });

    for (const user of dbUsers) {
      results[user.id] = user;
      await writeCachedUser(USER_CACHE_PREFIX + user.id, user);
    }

    for (const id of missingIds) {
      if (!results[id]) {
        results[id] = null;
      }
    }
  }
  return uniqueIds.map(id => results[id] || null);
}

export async function updateUser(userId: string, data: UpdateableUserFields) {
  const updated = await prisma.user.update({
    where: { id: userId },
    data,
  }).catch((err) => {
    logger.error(`Failed to update user in updateUser: ${err}`);
    return null;
  });

  if (updated) {
    await redis_cache.set(USER_CACHE_PREFIX + userId, JSON.stringify(updated), "EX", 60 * 60);
  }

  return updated;
}

export async function invalidateUser(userId: string) {
  await redis_cache.del(USER_CACHE_PREFIX + userId);
}

// The bot caches the same row under a different name — `users:<id>`, plural — on the *primary* Redis
// with a 30 minute TTL (badbot-bot/base/cache_keys.ts). The name is mirrored here the way the Prisma
// schemas are: a balance this service changes but only invalidates on its own tier stays wrong in
// Discord until that TTL runs out.
const BOT_USER_CACHE_KEY = (userId: string) => `users:${userId}`;

/**
 * Clears every cached copy of a user row: this service's tier and the bot's. Best effort on both —
 * callers reach this after the write to Postgres has already committed, so a cache tier being down
 * must not turn a successful mutation into a failed request.
 */
export async function invalidateUserEverywhere(userId: string) {
  if (!userId) return;
  await Promise.all([
    invalidateUser(userId).catch((err) => logger.warn(`Failed to invalidate api user cache for ${userId}: ${err}`)),
    redis.del(BOT_USER_CACHE_KEY(userId)).catch((err) => logger.warn(`Failed to invalidate bot user cache for ${userId}: ${err}`)),
  ]);
}

