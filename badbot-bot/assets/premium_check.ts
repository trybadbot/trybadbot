import { database } from "../base/prisma";
import { redis } from "../base/redis";

interface PremiumStatus {
  allowed: boolean;
  tier: 0 | 1 | 2;
  reason?: string;
}

export async function checkGuildPremiumStatus(guildId: string): Promise<PremiumStatus> {
  const cacheKey = `premium_status:${guildId}`;

  // Check cache first
  const cached = await redis.get(cacheKey);
  if (cached) return JSON.parse(cached);

  // Bot 3+ are always premium (dedicated instances)
  if (global.botnumber > 2) {
    const result: PremiumStatus = { allowed: true, tier: 2 };
    await redis.setex(cacheKey, 300, JSON.stringify(result));
    return result;
  }

  // Check Tier 2 (Premium table)
  const tier2 = await database.premium.findFirst({ where: { serverid: guildId } });
  if (tier2?.end && new Date(tier2.end) > new Date()) {
    const result: PremiumStatus = { allowed: true, tier: 2 };
    await redis.setex(cacheKey, 300, JSON.stringify(result));
    return result;
  }

  // Check Tier 1 (Prime table)
  const tier1 = await database.prime.findFirst({ where: { guild: guildId } });
  if (tier1?.end && new Date(tier1.end) > new Date()) {
    const result: PremiumStatus = { allowed: true, tier: 1 };
    await redis.setex(cacheKey, 300, JSON.stringify(result));
    return result;
  }

  // Not premium
  const result: PremiumStatus = { allowed: false, tier: 0, reason: 'No active subscription' };
  await redis.setex(cacheKey, 600, JSON.stringify(result)); // Cache longer for non-premium
  return result;
}
