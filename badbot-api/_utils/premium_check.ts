import { prisma } from "../base/prisma";
import { redis } from "../base/redis";

interface PremiumStatus {
  allowed: boolean;
  tier: 0 | 1 | 2;
}

export async function checkGuildPremiumStatus(guildId: string, botnumber?: number): Promise<PremiumStatus> {
  const cacheKey = `premium_status:${guildId}`;
  const cached = await redis.get(cacheKey);
  if (cached) return JSON.parse(cached);

  // Dedicated premium bot instances
  if (botnumber && botnumber > 1) {
    const result: PremiumStatus = { allowed: true, tier: 2 };
    await redis.setex(cacheKey, 300, JSON.stringify(result));
    return result;
  }

  // Check Tier 2 (Premium table — serverid field)
  const tier2 = await prisma.premium.findFirst({ where: { serverid: guildId } });
  if (tier2?.end && new Date(tier2.end) > new Date()) {
    const result: PremiumStatus = { allowed: true, tier: 2 };
    await redis.setex(cacheKey, 300, JSON.stringify(result));
    return result;
  }

  // Check Tier 1 (Prime table — guild field)
  const tier1 = await prisma.prime.findFirst({ where: { guild: guildId } });
  if (tier1?.end && new Date(tier1.end) > new Date()) {
    const result: PremiumStatus = { allowed: true, tier: 1 };
    await redis.setex(cacheKey, 300, JSON.stringify(result));
    return result;
  }

  // Not premium
  const result: PremiumStatus = { allowed: false, tier: 0 };
  await redis.setex(cacheKey, 600, JSON.stringify(result));
  return result;
}
