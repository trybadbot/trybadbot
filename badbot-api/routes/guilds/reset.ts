import { io } from "../..";
import { redis } from "../../base/redis";
import { getGuildSettings } from "../../_utils/guilds";
import { prisma } from "../../base/prisma";
import { Request, Response } from "express";

export default async function GuildReset(req: Request, res: Response) {
  // Validate that the user is an owner
  if (!res.locals.guild.owner) return res.status(403).json({ error: "Owner only :-)", success: false });

  // Delete the entire thing. Will basically reset it as if the guild has no settings
  await prisma.guild.delete({ where: { id: req.params.guild_id } });
  // Delete twitch settings, since it's not in guild table
  await prisma.twitchNotification.deleteMany({ where: { guild: req.params.guild_id } });
  // Delete guild cache
  await redis.del(`guild_${req.params.guild_id}`);
  let result = await getGuildSettings(req.params.guild_id, res.locals.serverSettings.botnumber);

  res.json({ success: true });
  return io
    .to(`guild_${req.params.guild_id}`)
    .emit("guild", {
      ...result,
      id: req.params.guild_id,
      name: res.locals.guild.name,
      settings: { language: result.language, prefix: result.prefix },
      owner: true,
    });
}
