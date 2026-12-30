// Mirror of badbot-bot/base/released_guild.ts. Kept free of prisma/redis imports so it can be
// exercised directly; premiumLifecycle.ts supplies the real clients.

export interface ReleasedGuildDeps {
  guild: {
    updateMany(args: {
      where: { id: string; botnumber: number };
      data: { botnumber: number };
    }): Promise<{ count: number }>;
  };
  unlink(key: string): Promise<unknown>;
}

/**
 * Hands the guild a released Premium bot served back to the public bot.
 *
 * Only the bot's guildDelete used to reset `guild.botnumber`, and it never runs on a release: the
 * lapsed bot is stopped, not made to leave. The stale value then refused every Prime invite into the
 * guild ("There is linked Premium with this server") while `##srv prem` found no subscription at all.
 *
 * Keyed on the primary key and conditional on `botnumber = n`, so it is never a table scan and never
 * takes a guild away from whichever bot has served it since.
 */
export async function resetReleasedGuild(
  deps: ReleasedGuildDeps,
  n: number,
  serverid: string | null | undefined
): Promise<boolean> {
  if (!serverid || !Number.isInteger(n) || n <= 2) return false;

  const { count } = await deps.guild.updateMany({
    where: { id: serverid, botnumber: n },
    data: { botnumber: 1 }
  });
  if (count === 0) return false;

  // The bot reads guild settings through this key for up to 7 days.
  await deps.unlink(`guild_${serverid}`);
  return true;
}
