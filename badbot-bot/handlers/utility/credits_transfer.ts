import { database } from '../../base/prisma';
import { invalidateUser } from '../../base/cache_keys';
import { MAX_CREDITS } from './credits_amount';

// Kept apart from credits.ts so the money movement can be exercised without constructing an Eris
// client. Nothing here knows about Discord.

export type TransferFailure = 'self' | 'insufficient' | 'missing_sender' | 'missing_recipient' | 'recipient_limit';

export class TransferError extends Error {
	constructor(readonly code: TransferFailure) {
		super(code);
	}
}

export async function transferCredits(
	fromUserId: string,
	toUserId: string,
	amount: number,
	amount2: number,
	reason: string,
) {
	// Both sides of a self-transfer are the same row, so the debit and the credit would overwrite each
	// other and mint the tax difference.
	if (fromUserId === toUserId) throw new TransferError('self');

	const result = await database.$transaction(async (prisma) => {
		// The balance check IS the write. Reading the balance and then deciding in JS lets concurrent
		// transfers each read the same figure and each apply a decrement on top of it, which is how the
		// sender ends up negative while the recipient is credited once per process. Postgres re-evaluates
		// `credits >= amount` against the committed row when it releases the row lock, so only the
		// transfers the balance can actually cover match a row.
		const debit = () =>
			prisma.user.updateMany({
				where: { id: fromUserId, credits: { gte: amount } },
				data: { credits: { decrement: amount } },
			});
		// Same pattern on the receiving side: a balance may not pass MAX_CREDITS, because one above 2^53
		// can no longer be read back as a number. The old `Int` schema refused the overflow in Prisma; the
		// int8 column does not, so the guard is here.
		const credit = () =>
			prisma.user.updateMany({
				where: { id: toUserId, credits: { lte: MAX_CREDITS - amount2 } },
				data: { credits: { increment: amount2 } },
			});

		// Take the two rows in a fixed id order so a simultaneous A→B and B→A cannot each sit on the
		// lock the other is waiting for.
		let debited: { count: number };
		let credited: { count: number };
		if (fromUserId < toUserId) {
			debited = await debit();
			credited = await credit();
		} else {
			credited = await credit();
			debited = await debit();
		}

		if (debited.count === 0) {
			const sender = await prisma.user.findUnique({ where: { id: fromUserId }, select: { id: true } });
			throw new TransferError(sender ? 'insufficient' : 'missing_sender');
		}
		if (credited.count === 0) {
			const recipient = await prisma.user.findUnique({ where: { id: toUserId }, select: { id: true } });
			throw new TransferError(recipient ? 'recipient_limit' : 'missing_recipient');
		}

		// Ledger balances are read back inside the transaction. Derived from the pre-transfer snapshot
		// they record a figure neither account ever held as soon as anything else touches the rows.
		const fromAfter = await prisma.user.findUnique({ where: { id: fromUserId }, select: { credits: true } });
		const toAfter = await prisma.user.findUnique({ where: { id: toUserId }, select: { credits: true } });

		await prisma.transactions.create({
			data: {
				from: fromUserId,
				to: toUserId,
				tax: amount - amount2,
				credits: amount,
				balance: fromAfter?.credits ?? 0,
				to_balance: toAfter?.credits ?? 0,
				time: new Date(),
				reason: reason,
			},
		});

		return { fromUser: fromAfter, toUser: toAfter };
	});

	await Promise.all([invalidateUser(fromUserId), invalidateUser(toUserId)]);

	return result;
}
