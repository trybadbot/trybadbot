import { redis } from './redis';

/**
 * TTL constants in seconds for Redis keys
 * allows buffer for cron timing
 */
export const TTL = {
  DAY: 90000,          // 25 hours
  WEEK: 691200,        // 8 days
  MONTH: 2764800,      // 32 days
  DAILY_STATS: 172800, // 48 hours
} as const;

/**
 * Non-blocking SCAN iterator that replaces blocking KEYS command.
 * Processes keys in batches to avoid blocking Redis.
 *
 * @param pattern - Redis glob pattern (e.g., 'members_text_xp_day_*')
 * @param batchSize - Number of keys to fetch per SCAN iteration (default: 500)
 * @param onBatch - Callback to process each batch of keys
 * @param delayMs - Delay in ms between batches to avoid monopolizing Redis (default: 100)
 * @returns Total number of keys processed
 */
export async function scanKeys(
  pattern: string,
  batchSize: number,
  onBatch: (keys: string[]) => Promise<void>,
  delayMs: number = 100
): Promise<number> {
  let cursor = '0';
  let totalProcessed = 0;

  do {
    const [nextCursor, keys] = await redis.scan(
      cursor,
      'MATCH',
      pattern,
      'COUNT',
      batchSize
    );
    cursor = nextCursor;

    if (keys.length > 0) {
      await onBatch(keys);
      totalProcessed += keys.length;
    }

    // Brief pause between batches to avoid monopolizing Redis
    if (cursor !== '0' && delayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  } while (cursor !== '0');

  return totalProcessed;
}

/**
 * Batch delete keys using UNLINK (non-blocking DEL).
 *
 * @param keys - Array of keys to delete
 */
export async function batchUnlink(keys: string[]): Promise<void> {
  if (keys.length === 0) return;

  // UNLINK is non-blocking unlike DEL
  await redis.unlink(...keys);
}

/**
 * Acquire a distributed lock for cron jobs to prevent multiple bots
 * from running the same cleanup simultaneously.
 *
 * @param name - Lock name (e.g., 'points_daily_reset')
 * @param ttlSeconds - Lock TTL in seconds
 * @returns true if lock acquired, false otherwise
 */
export async function acquireCronLock(name: string, ttlSeconds: number): Promise<boolean> {
  const lockKey = `cron:lock:${name}`;
  const result = await redis.set(lockKey, '1', 'EX', ttlSeconds, 'NX');
  return result === 'OK';
}

/**
 * Set TTL on a key only if it doesn't already have one (NX flag).
 * Useful for ensuring keys expire without resetting existing TTLs.
 *
 * @param key - Redis key
 * @param ttlSeconds - TTL in seconds
 */
export async function setTTLIfNotExists(key: string, ttlSeconds: number): Promise<void> {
  // EXPIRE with NX only sets TTL if the key has no TTL
  await redis.expire(key, ttlSeconds, 'NX');
}

/**
 * Pipeline helper to add TTL to day/week/month XP keys after incrementing.
 * Use this after zincrby operations for text/voice XP.
 *
 * @param guildId - Guild ID
 * @param keyPrefix - Key prefix (e.g., 'members_text_xp', 'members_voice_xp')
 */
export async function setXPKeysTTL(guildId: string, keyPrefix: string): Promise<void> {
  const pipeline = redis.pipeline();
  pipeline.expire(`${keyPrefix}_day_${guildId}`, TTL.DAY, 'NX');
  pipeline.expire(`${keyPrefix}_week_${guildId}`, TTL.WEEK, 'NX');
  pipeline.expire(`${keyPrefix}_month_${guildId}`, TTL.MONTH, 'NX');
  await pipeline.exec();
}

/**
 * Set TTL on daily stats key if not already set.
 *
 * @param guildId - Guild ID
 */
export async function setDailyStatsTTL(guildId: string): Promise<void> {
  await redis.expire(`daily_${guildId}`, TTL.DAILY_STATS, 'NX');
}
