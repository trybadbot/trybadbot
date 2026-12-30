import { prisma } from '../../base/prisma';
import { redis } from '../../base/redis';
import { io } from "../../index";

export default async function GuildSettings(req: any, res: any){

  let data = {
    language: req.body.language || res.locals.serverSettings.language || "en",
    prefix: String(req.body.prefix || res.locals.serverSettings.prefix || "#")
      .replace(/\s/g, "")
      .trim(),
  };

  await prisma.guild.update({
    where: { id: req.params.guild_id },
    data,
  });

  await prisma.panelLogs.create({
    data: {
      user: res.locals.user_id,
      guild: req.params.guild_id,
      action: "Updated Server Settings (prefix, language)",
    },
  });

  await redis.unlink(`guild_${req.params.guild_id}`);

  res.json({ success: true });
  io.to(`guild_${req.params.guild_id}`).emit("guild", {
    id: req.params.guild_id,
    ...data,
    settings: data
  });
};
