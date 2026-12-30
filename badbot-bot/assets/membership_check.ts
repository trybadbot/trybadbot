import { database } from "../base/prisma";
import { redis } from "../base/redis";

interface MembershipStatus {
  active: boolean;
  tier: number;
}

/**
 * Membership is a *user* subscription (profile customisation), distinct from the guild-level
 * Prime/Premium tiers in premium_check.ts — a user can hold one on any bot variant.
 *
 * check_membership_end.ts zeroes membership_tier when a subscription lapses, but that cron runs on
 * an interval, so membership_end is checked here too rather than trusting the tier alone.
 */
export async function checkUserMembership(userId: string): Promise<MembershipStatus> {
  const cacheKey = `membership_status:${userId}`;

  const cached = await redis.get(cacheKey);
  if (cached) return JSON.parse(cached);

  const user = await database.user.findUnique({
    where: { id: userId },
    select: { membership_tier: true, membership_end: true },
  });

  const active = Boolean(
    user?.membership_tier && (!user.membership_end || new Date(user.membership_end) > new Date()),
  );
  const result: MembershipStatus = { active, tier: user?.membership_tier || 0 };

  // Mirrors premium_check.ts: cache a denial longer than a grant, so a new subscriber is not left
  // locked out for long.
  await redis.setex(cacheKey, active ? 300 : 600, JSON.stringify(result));
  return result;
}
