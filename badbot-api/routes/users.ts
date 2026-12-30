import { Router } from "../index";
import { getGuilds } from "../_utils/guilds";

Router.set("searchUsers", async function (req, res) {
  if (!req.headers.authorization) return res.status(401).json({ error: "no authorization code" });
  // Permission validation
  const guilds = await getGuilds(req.headers.authorization);
  if (guilds.error) return res.status(403).json("NO_ACCESS");

  const guild = guilds.find((g: { id: string }) => g.id === req.query.guildID);
  if (!guild) return res.status(403).json("NO ACCESS");

  if ((guild.permissions & 8) !== 8) {
    // Audit log: Permission denied
    console.warn(`[AUDIT] Permission denied - User attempted to access guild ${req.query.guildID} without administrator permission`);
    return res.status(403).json("NO ACCESS");
  }

  if (typeof req.query.username !== "string" || !req.query.username)
    return res.status(401).json({ error: "No username provided to search with." });

  // TODO: create function that find many users by username
  return res.status(404);
});
