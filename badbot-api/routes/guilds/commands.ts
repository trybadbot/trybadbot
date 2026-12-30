import { prisma } from "../../base/prisma";
import { redis } from "./../../base/redis";
import { io } from "./../../index";

const COMMANDS = [
  "moveme",
  "color",
  "colors",
  "short",
  "roll",
  "profile",
  "rank",
  "rep",
  "top",
  "credits",
  "title",
  "user",
  "avatar",
  "server",
  "roles",
  "setnick",
  "ban",
  "unban",
  "kick",
  "vkick",
  "mute",
  "unmute",
  "vmute",
  "unvmute",
  "clear",
  "move",
  "role",
  "points",
  "warn",
  "removewarn",
  "warnings",
  "lock",
  "unlock",
  "temp",
  "setcolor",
  "reset",
  "play",
  "search",
  "queue",
  "stop",
  "vol",
  "pause",
  "np",
  "skip",
  "repeat",
  "seek",
  "24/7",
  "vip"
]
export default async function GuildCommands(req: any, res: any){
  if(!req.params.command && !COMMANDS.includes(req.params.command)) return res.status(404).json({error: 404})
  io.to(`guild_${req.params.guild_id}`).emit("guild", { id: req.params.guild_id, commands: {[req.params.command] : req.body} });

  let commands: { [key: string]: any } = {};
  let updateSlash = {};
  if (res.locals.serverSettings.commands) commands = res.locals.serverSettings.commands;

  if (req.body && req.params.command) {
    let myCommand = { ...req.body };
    if (commands[req.params.command] && commands[req.params.command].enabled !== myCommand.enabled) {
      updateSlash = { slash_version: 0 };
    }
    commands[req.params.command] = myCommand;
  }

  // check aliases ---
  const checkAliases: string[] = [];
  const commandsKeys = Object.keys(commands);

  for (const key of commandsKeys.sort((a, b) =>
    a === req.params.command ? -1 : b === req.params.command ? 1 : 0
  )) {
    if (key === "id") continue;

    const aliases = commands[key].aliases;
    if (commands[key].aliases) {
      for (let [index, alias] of aliases.entries()) {
        if (/\s/.test(alias)) return res.status(403).json(`-${alias}- has whitespace.`);
        if (checkAliases.includes(alias.toLowerCase())) {
          commands[key].aliases.splice(index, 1);
          //return res.status(403).json(`-${alias}- already used.`);
        }
        checkAliases.push(alias.toLowerCase());
      }
    }
  }
  // end check aliases
  await prisma.guild.update({
    where: { id: req.params.guild_id },
    data: { ...updateSlash, commands: JSON.stringify(commands) },
  });

  await prisma.panelLogs.create({
    data: {
      user: res.locals.user_id,
      guild: req.params.guild_id,
      action: `Updated command /${req.params.command}`
    },
  });

  await redis.unlink(`guild_${req.params.guild_id}`);

  res.json(commands);

};
