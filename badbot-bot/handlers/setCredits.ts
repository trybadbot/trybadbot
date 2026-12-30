import { database } from '../base/prisma';
import { invalidateUser } from '../base/cache_keys';
import { MAX_CREDITS } from './utility/credits_amount';

// A staff balance adjustment is recorded in #credits-logs and nowhere else. It used to also write a
// `transactions` row, which surfaced to the user in the dashboard's credit history as a self-transfer
// carrying the reason "Your credits have been set by a staff member" — the one record this command is
// required not to leave behind. The read-modify-write and its transaction went with it: a single
// `update` sets an absolute value atomically without one.
export async function setCredits(userId: string, amount: number) {
  // The column is int8 and would take a larger figure, but no balance may pass MAX_CREDITS: a value
  // above 2^53 cannot be read back as a number, so writing one would lock the account out of every
  // read. parseInt also rounds long digit strings, so an unsafe input is not the figure that was typed.
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_CREDITS) {
    throw new Error(`Amount must be a whole number from 0 to ${MAX_CREDITS}`);
  }
  const updatedUser = await database.user
    .update({
      where: { id: userId },
      data: { credits: amount },
    })
    .catch((err: any) => {
      if (err?.code === 'P2025') throw new Error(`User with ID ${userId} not found`);
      throw err;
    });

  // Invalidate rather than repopulate. The previous code deleted `user:<id>` — singular, a key no
  // reader ever looks at — so the real `users:<id>` entry survived and the new balance did not show
  // for up to 30 minutes. It then wrote that misspelled key with NO TTL, leaving an orphan forever.
  await invalidateUser(userId);

  return updatedUser;
}
