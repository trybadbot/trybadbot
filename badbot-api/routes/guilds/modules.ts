import { redis } from "./../../base/redis";
import { io } from "../../index";
import { prisma } from "../../base/prisma";
import { checkGuildPremiumStatus } from '../../_utils/premium_check';

export default async function GuildModules(req: any, res: any){
  if (res.locals.serverSettings?.protection?.only_owner && req.params.module === "protection" && !res.locals.guild.owner) {
      return res.status(403).json({ error: "Owner only. but nice try :-)", strings: ["contact_owner_allow"] });
  }

  // Leveling module toggle is premium-only
  if (req.params.module === "leveling") {
    const premiumStatus = await checkGuildPremiumStatus(req.params.guild_id, res.locals.serverSettings.botnumber);
    if (!premiumStatus.allowed) {
      return res.status(403).json({ error: "The leveling system is a Premium feature.", strings: ["premium_required"] });
    }
  }

  let modules = { ...res.locals.serverSettings.modules, [req.params.module]: req.body.enabled };
  await prisma.guild.update({
    where: { id: req.params.guild_id },
    data: { modules: JSON.stringify(modules) },
  });

  await prisma.panelLogs.create({
    data: {
      user: res.locals.user_id,
      guild: req.params.guild_id,
      action: `${req.body.enabled ? "Enabled" : "Disabled"} ${req.params.module}`,
    },
  });

  await redis.unlink(`guild_${req.params.guild_id}`);

  res.json(modules);
  return io.to(`guild_${req.params.guild_id}`).emit("guild", { id: req.params.guild_id, modules: {[req.params.module]: req.body.enabled} });
};
