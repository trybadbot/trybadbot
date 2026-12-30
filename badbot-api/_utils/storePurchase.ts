import { prisma } from "../base/prisma";
import { invalidateUserEverywhere } from "./userCache";

type OwnedRow = {
  credits: number;
  ownedbgs: string;
  ownedbadges: string;
  current_badge: string | null;
};

export type PurchaseResult = { status: "ok"; balance: number } | { status: "insufficient" } | { status: "missing" };

/** Badge slots the profile card and the dashboard both cap at (badbot-web/pages/badges.jsx). */
export const MAX_BADGE_SLOTS = 5;

/** A badge slot is 1..MAX_BADGE_SLOTS, and must be a real integer — see the note at the call site. */
export function isBadgeSlot(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_BADGE_SLOTS;
}

/** Adds an item number to a comma-separated owned list, without duplicating one already there. */
export function appendOwned(list: string | null | undefined, item: unknown): string {
  const current = String(list ?? "")
    .split(",")
    .filter((v) => v !== "");
  const value = String(item);
  if (current.includes(value)) return current.join(",");
  current.push(value);
  return current.join(",");
}

/**
 * Debits `price` and applies `changes` as one transaction.
 *
 * The balance check is the write's own predicate. Reading the balance and then issuing a relative
 * decrement let concurrent purchases each clear the same figure and each subtract from it, so a user
 * could buy several items for the price of one and land on a negative balance — the same defect the
 * credit transfer had.
 *
 * `changes` is built from the row read *after* the debit, which matters beyond freshness: that debit
 * holds an exclusive lock on the row for the rest of the transaction, so the read-modify-write of the
 * comma-separated owned lists is serialised too. Building them from the copy loaded at the start of
 * the request meant two purchases in flight together resolved to whichever wrote last, silently
 * dropping the other item.
 */
export async function buyWithCredits(
  userId: string,
  price: number,
  changes: (owned: OwnedRow) => Record<string, unknown>,
): Promise<PurchaseResult> {
  const result = await prisma.$transaction(async (tx): Promise<PurchaseResult> => {
    const debited = await tx.user.updateMany({
      where: { id: userId, credits: { gte: price } },
      data: { credits: { decrement: price } },
    });

    if (debited.count === 0) {
      const exists = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      return { status: exists ? "insufficient" : "missing" };
    }

    const row = await tx.user.findUnique({
      where: { id: userId },
      select: { credits: true, ownedbgs: true, ownedbadges: true, current_badge: true },
    });
    if (!row) return { status: "missing" };
    const owned = { ...row, credits: Number(row.credits) };

    // `select` so the write does not drag the whole row back over the wire on a hot path.
    await tx.user.update({ where: { id: userId }, data: changes(owned), select: { id: true } });

    // Post-debit balance, read inside the transaction, so the ledger records what the account
    // actually held rather than a figure derived from a pre-purchase snapshot.
    return { status: "ok", balance: owned.credits };
  });

  if (result.status === "ok") await invalidateUserEverywhere(userId);
  return result;
}
