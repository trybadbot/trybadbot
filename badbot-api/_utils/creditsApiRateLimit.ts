import type Redis from "ioredis";
import { DependencyUnavailableError } from "./creditsApiErrors";

// A fixed server-side Lua script (Redis EVAL); keys and the TTL travel as KEYS/ARGV and are never
// interpolated into it. INCR and EXPIRE run as one step — issued separately, a process that died
// between them left a counter with no TTL — and it takes any number of keys so a request's buckets
// cost one round trip. The primary Redis is a single node, so multi-key scripts are safe on it.
export const RATE_LIMIT_SCRIPT = `
local counts = {}
for i, key in ipairs(KEYS) do
  local count = redis.call('incr', key)
  if count == 1 then redis.call('expire', key, ARGV[1]) end
  counts[i] = count
end
return counts
`;

export interface RateLimitBucket {
  key: string;
  limit: number;
}

export interface RateLimitResult extends RateLimitBucket {
  count: number;
  remaining: number;
  /** Seconds until this window ends and the count starts over. */
  resetSeconds: number;
  allowed: boolean;
}

async function incrementAll(redis: Redis, keys: string[], ttlSeconds: number): Promise<number[]> {
  let counts: unknown;
  try {
    counts = await redis.eval(RATE_LIMIT_SCRIPT, keys.length, ...keys, ttlSeconds);
  } catch (err) {
    throw new DependencyUnavailableError("redis", err);
  }
  if (!Array.isArray(counts) || counts.length !== keys.length) {
    throw new DependencyUnavailableError("redis", new Error("unexpected rate-limit script reply"));
  }
  return counts.map(Number);
}

/** Counts one request against every bucket, in fixed windows aligned to the clock. */
export async function consume(
  redis: Redis,
  buckets: RateLimitBucket[],
  windowSeconds: number,
  nowMs: number,
): Promise<RateLimitResult[]> {
  const nowSeconds = Math.floor(nowMs / 1000);
  const windowStart = nowSeconds - (nowSeconds % windowSeconds);
  const resetSeconds = windowStart + windowSeconds - nowSeconds;

  const counts = await incrementAll(
    redis,
    buckets.map((bucket) => `${bucket.key}:${windowStart}`),
    windowSeconds,
  );

  return buckets.map((bucket, i) => ({
    ...bucket,
    count: counts[i],
    remaining: Math.max(0, bucket.limit - counts[i]),
    resetSeconds,
    allowed: counts[i] <= bucket.limit,
  }));
}
