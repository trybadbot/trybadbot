import type { PrismaClient } from "@prisma/client";

/**
 * The Credits API addresses users by Discord id, and most ids it is handed belong to people who have
 * never used the bot, so they have no `users` row. Such an id is given one with 0 credits — the same row
 * the bot creates the first time it meets someone (badbot-bot/services/database/index.ts) — so every
 * endpoint can carry on as if the account had always existed. The id is not checked with Discord: the
 * path schema only guarantees it is a 17–20 digit snowflake.
 *
 * Returns how many rows this call inserted. Ids that already have a row are left untouched, and a race
 * with the bot or another pod creating the same row is harmless: ON CONFLICT DO NOTHING, theirs wins.
 */
export async function ensureUsers(prisma: PrismaClient, userIds: string[]): Promise<number> {
  const ids = [...new Set(userIds)];
  const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } });
  const present = new Set(rows.map((row) => row.id));
  const missing = ids.filter((id) => !present.has(id));
  if (missing.length === 0) return 0;

  // `discriminator` is required with no default; everything else takes the schema's defaults. The bot
  // fills in the name and avatar the next time it sees the user.
  const { count } = await prisma.user.createMany({
    data: missing.map((id) => ({ id, discriminator: 0 })),
    skipDuplicates: true,
  });
  return count;
}
