import { Router } from "..";
import { ensureActiveSubscription } from "../_utils/subscriptionGate";
import { redis } from "../base/redis"

import { getGuilds, getGuildSettings } from "../_utils/guilds";
import { prisma } from "../base/prisma";

Router.set("reset", async function (req, res) {
  // If there was no guild id please error out
  if(!req.headers.authorization) return res.status(401).json({error: "no authorization code"});
  if (!req.params.guild_id) {
    return res.status(401).json({ error: "No guild_id in the params", success: false });
  }
  // Permission validation
  const guilds = await getGuilds(req.headers.authorization);
  const guild = guilds.find((g: { id: string }) => g.id === req.params.guild_id);
  if (!guild) return res.status(403).json("NO ACCESS");

  // Validate that the user is an admin
  if (!guild.owner) return res.status(403).json({ error: "Owner only :-)", success: false });
  if (!(await ensureActiveSubscription(req.params.guild_id, res))) return;
  const result = typeof req.params.guild_id === "string" ? await getGuildSettings(req.params.guild_id) : undefined;

  // Delete the entire thing. Will basically reset it as if the guild has no settings
  if(result) {
    await prisma.guild.delete({ where: { id: req.params.guild_id } });
    await redis.del(`guild_${req.params.guild_id}`);
    await getGuildSettings(req.params.guild_id, result.botnumber)
  }

  return res.json({ success: true });
});
