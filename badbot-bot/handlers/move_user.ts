import { database } from '../base/prisma';
import { invalidateUser } from '../base/cache_keys';
import { convertBigInts } from '../base/prisma_bigint';

// Balance half of ##move, kept apart from my_commands.js so it can be exercised without a gateway
// client. The XP zset, premium/prime reassignment and the operator plumbing stay at the call site.

export type MoveResult = { moved: false } | { moved: true; credits: number; balance: number; rep: number };

type SourceRow = { credits: number; balance: number; rep: number; moved: number | null };

/**
 * Drains one account's credits and balance into another, exactly once.
 *
 * The source row is locked with SELECT … FOR UPDATE before anything is read from it, so the figures
 * credited to the destination are the figures actually removed from the source — a plain read leaves a
 * window in which a transfer or a daily claim lands in between and the difference is created or
 * destroyed.
 *
 * `moved` is the idempotency guard. The previous implementation credited the destination first and
 * only then zeroed the source, and that second write passed `xp: 0` — not a column on `users`, since
 * XP lives in the users_text_xp zset. Prisma rejected the unknown argument every time, so the throw
 * landed after the destination had already been credited and every run duplicated the balance.
 */
export async function moveUserBalances(oldUserId: string, newUserId: string, force = false): Promise<MoveResult> {
	const result = await database.$transaction(async (tx) => {
		const rows = await tx.$queryRaw<SourceRow[]>`
			SELECT credits, balance, rep, moved FROM users WHERE id = ${oldUserId} FOR UPDATE`;
		// Raw rows skip the bigint conversion model queries get, and `credits` is int8.
		const source = convertBigInts(rows[0]);
		if (!source) throw new Error(`User with ID ${oldUserId} not found`);
		if (!force && source.moved) return { moved: false } as MoveResult;

		const destination = await tx.user.findUnique({ where: { id: newUserId }, select: { rep: true } });
		if (!destination) throw new Error(`User with ID ${newUserId} not found`);

		await tx.user.update({
			where: { id: oldUserId },
			data: { credits: 0, rep: 0, name: 'moved', moved: 1, balance: 0, lastModified: new Date() },
		});

		await tx.user.update({
			where: { id: newUserId },
			data: {
				lastModified: new Date(),
				moved_to: 1,
				...(source.rep > destination.rep && { rep: source.rep }),
				credits: { increment: source.credits },
				balance: { increment: source.balance || 0 },
			},
		});

		return { moved: true, credits: source.credits, balance: source.balance, rep: source.rep } as MoveResult;
	});

	if (result.moved) await Promise.all([invalidateUser(oldUserId), invalidateUser(newUserId)]);

	return result;
}
