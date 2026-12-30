import bot from "../../base/bot";
import { database } from "../../base/prisma";
import Logger from "@ayanaware/logger";
import { createExpiryScheduler, ExpiredAction, RETRY_AFTER_MS, TICK_MS } from "./expired_actions";

const logger = Logger.get();

const REASON = "TIME ENDED.";
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function lift({ action, guild: guildID, member: memberID }: ExpiredAction) {
  if (!guildID) return;
  // Only one cluster of the public bot syncs, so the guild may live in another process.
  const guild = bot.guilds.get(guildID);

  if (action === "ban") {
    await bot.unbanGuildMember(guildID, memberID, REASON);
  } else if (action === "mute") {
    const mutedRole = guild
      ? guild.roles.find((r) => r.name === "Muted")
      : (await bot.getRESTGuildRoles(guildID)).find((r) => r.name === "Muted");
    if (mutedRole) await bot.removeGuildMemberRole(guildID, memberID, mutedRole.id, REASON);
  } else if (action === "vmute") {
    if (guild) {
      const voiceState = guild.members.get(memberID)?.voiceState;
      if (!voiceState?.channelID || !voiceState.mute) return;
    }
    // Raw request: editGuildMember builds a Member from the cached guild, which may be missing here.
    await bot.requestHandler.request("PATCH", `/guilds/${guildID}/members/${memberID}`, true, { mute: false, reason: REASON });
  }
}

export default async function unAction() {
  const liftable = () => ({
    botnumber: global.botnumber,
    OR: [{ action: { in: ["mute" as const, "ban" as const] } }, { action: "vmute" as const, left: null }],
  });

  const scheduler = createExpiryScheduler({
    now: Date.now,
    fetchEndingBefore: (horizon, skipIds, take) =>
      database.actions.findMany({
        where: { ...liftable(), time: { lte: horizon }, id: { notIn: skipIds } },
        select: { id: true, time: true },
        orderBy: { time: "asc" },
        take,
      }),
    fetchByIds: (ids) =>
      database.actions.findMany({
        where: { ...liftable(), id: { in: ids } },
        select: { id: true, action: true, guild: true, member: true, time: true },
      }),
    lift,
    // Still requiring an expired time leaves a row alone if the member was punished again meanwhile.
    remove: (ids) => database.actions.deleteMany({ where: { id: { in: ids }, time: { lte: new Date() } } }),
    onError: ({ id, action, guild, member }, err, willRetry) =>
      logger.error(`❌ Could not lift expired ${action} #${id} (guild ${guild}, member ${member}), ${willRetry ? "will retry" : "giving up"}: ${message(err)}`),
  });

  // Every command, automod and anti-raid punishment goes through one of these calls, so watching them
  // here gives an exact end time without polling.
  database.$use(async (params, next) => {
    const result = await next(params);
    if (params.model === "Actions" && ["create", "update", "upsert"].includes(params.action)) {
      const { data, update, create, where } = params.args;
      const action = (create ?? data)?.action ?? where?.action_member_guild?.action;
      const time = (update ?? data)?.time;
      // Discord ends timeouts by itself
      if (time instanceof Date && result?.id && action !== "timeout") scheduler.register(result.id, time);
    }
    return result;
  });

  setInterval(() => {
    scheduler.tick().catch((err) => logger.error(`❌ UnAction error: ${message(err)}`));
  }, TICK_MS);

  // Other clusters of the public bot lift what they wrote; the first one also covers the rest.
  if (global.botnumber === 1 && bot.options.firstShardID !== 0) return;

  const runSync = async () => {
    let next = Date.now() + RETRY_AFTER_MS;
    try {
      next = await scheduler.sync();
    } catch (err) {
      logger.error(`❌ UnAction sync error: ${message(err)}`);
    }
    setTimeout(runSync, Math.max(0, next - Date.now()));
  };
  // Spread, so restarting every bot at once does not land all their queries together.
  setTimeout(runSync, 5_000 + Math.random() * 55_000);
}
