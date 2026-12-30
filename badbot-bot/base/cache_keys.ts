import { redis } from './redis';

// Single owner of the shared cache key names and their invalidation.
//
// This exists because the names were previously written out at each call site, and one of them was
// wrong: setCredits deleted `user:<id>` while every reader used `users:<id>`, so an admin setting a
// balance saw no effect for up to 30 minutes. Import these instead of writing the string.
//
// Redis is shared by every bot process and the API, so one delete propagates to all of them — no
// pub/sub is needed to make an admin change take effect fleet-wide.

/** User row cache. Written by services/database/index.ts with a 30 minute TTL. */
export const userKey = (id: string) => `users:${id}`;

/** Guild settings cache. Written by shared_functions.getGuildSettings with a 7 DAY TTL — a missed
 *  invalidation here persists for a week, so never write a guild row without calling
 *  invalidateGuild(). */
export const guildKey = (id: string) => `guild_${id}`;

export async function invalidateUser(id: string): Promise<void> {
	if (!id) return;
	try {
		await redis.del(userKey(id));
	} catch {
		// Best effort: a failed delete only costs staleness until the TTL, and throwing here would
		// fail an admin command whose database write has already succeeded.
	}
}

export async function invalidateGuild(id: string): Promise<void> {
	if (!id) return;
	try {
		await redis.del(guildKey(id));
	} catch {
		/* see invalidateUser */
	}
}
