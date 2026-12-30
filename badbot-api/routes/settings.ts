import { Router } from "..";
import { ensureActiveSubscription } from "../_utils/subscriptionGate";
import { redis } from "../base/redis"
import { signPublish } from "../_utils/internalSign";
import { getGuilds, getGuildSettings } from "../_utils/guilds";
import { logForDebugging } from "../_utils/utils";
import { prisma } from "../base/prisma";
import { checkGuildPremiumStatus } from "../_utils/premium_check";

// Validation for voice_online statistics
const VALID_STATISTICS = [
  '[MembersCount]',
  '[OfflineCount]',
  '[OnlineCount]',
  '[BotsCount]',
  '[BoostsCount]',
  '[ChannelsCount]',
  '[RolesCount]',
  '[VoiceConnected]'
];

function validateVoiceOnlineData(data: any): boolean {
  // Must be an object, not array
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return false;
  }

  // Validate required root fields
  if (typeof data.no_bots !== 'boolean' ||
    !Array.isArray(data.hiddenChannels) ||
    !Array.isArray(data.status)) {
    return false;
  }

  // Validate hiddenChannels array contains only strings
  for (const channel of data.hiddenChannels) {
    if (typeof channel !== 'string') {
      return false;
    }
  }

  // Validate status array
  for (const item of data.status) {
    if (typeof item !== 'object' || item === null) {
      return false;
    }

    if (typeof item.channelName !== 'string' ||
      typeof item.type !== 'number' ||
      (item.channelId !== null && typeof item.channelId !== 'string')) {
      return false;
    }

    // Validate that channelName contains a valid statistic placeholder
    const hasValidStatistic = VALID_STATISTICS.some(stat =>
      item.channelName.includes(stat)
    );

    if (!hasValidStatistic) {
      return false;
    }

    // Validate channelId format if not null (Discord snowflake)
    if (item.channelId !== null && !/^\d{17,19}$/.test(item.channelId)) {
      return false;
    }
  }

  return true;
}

const embedRequests = new Map<string, number>();

Router.set("updateSettings", async function (req, res) {
  logForDebugging("Update settings", req.body);
  if (!req.body.method) return res.json("404");
  if (!req.body.guild_id) return;

  const guilds = await getGuilds(req.body.access);
  if (guilds.error) return res.status(403).json("NO ACCESS");

  const guild = guilds.find((g: { id: string }) => g.id === req.body.guild_id);
  if (!guild) return res.status(403).json("NO ACCESS");

  const userIdQuery = await prisma.users_Tokens.findUnique({
    where: {
      id: req.headers.authorization,
    },
  });
  if (!userIdQuery) return res.status(404).json({ error: "wrong token" });

  if (!Array.isArray(guilds)) return res.json(guilds);

  if ((guild.permissions & 8) !== 8) {
    // Audit log: Permission denied
    console.warn(`[AUDIT] Permission denied - User ${userIdQuery.user} attempted to access guild ${req.body.guild_id} without administrator permission`);
    return res.status(403).json("NO ACCESS");
  }

  if (!(await ensureActiveSubscription(req.body.guild_id, res))) return;

  const serverSettings = await getGuildSettings(req.body.guild_id);
  if (serverSettings.blacklist) return res.json({ error: "bad request" });
  if (
    serverSettings.botnumber > 1 &&
    serverSettings.protection?.probot_access === "members" &&
    !(guild.owner || serverSettings.protection.probot_members?.includes(userIdQuery.user))
  )
    return res.json({ error: "Contact the owner to allow you :-(", strings: ["contact_owner_allow"] });

  logForDebugging("data2", req.body.data);
  if (req.body.method.endsWith("EMBED")) {
    const requests = embedRequests.get(req.body.guild_id);
    if (requests) {
      if (requests >= 5) return res.status(429).send("Too many requests, please wait ...");
      else embedRequests.set(req.body.guild_id, requests + 1);
    } else {
      embedRequests.set(req.body.guild_id, 1);

      setTimeout(function () {
        embedRequests.delete(req.body.guild_id);
      }, 10000);
    }
  }

  let query = null;
  let myReturn: unknown = { status: "updated" };

  switch (req.body.method) {
    case "ADD_EMBED":
      query = await prisma.embeds.create({
        data: {
          name: 'new embed',
          guild: req.body.guild_id,
          embed: req.body.embed?.embed || undefined,
          content: req.body.embed?.content
        },
      });
      myReturn = query;
      const sent = await prisma.sentEmbeds.findMany({
        where: {
          guildId: req.body.guild_id,
          date: {
            gt: new Date(Date.now() - 365 * 24 * 60 * 60 * 1000)
          }
        }
      })
      // @ts-ignore
      for (let i = 0; i < myReturn.length; i++) {
        // @ts-ignore
        myReturn[i].sent = sent.filter(e => e.embedId === String(myReturn[i].id).padStart(32, "0"));
        // @ts-ignore
        if (!myReturn[i].sent.length) myReturn[i].sent = sent;
      }
      break;
    case "DELETE_EMBED":
      const checkDeleteEmbed = await prisma.embeds.findUnique({
        where: {
          id: req.body.embed_id
        }
      })
      if (!checkDeleteEmbed || checkDeleteEmbed.guild !== req.body.guild_id) res.status(400).json({ error: "Invalid embed id" });
      query = await prisma.embeds.delete({
        where: {
          id: req.body.embed_id
        },
      });
      myReturn = await prisma.embeds.findMany({
        where: {
          guild: req.body.guild_id,
        },
      });
      break;
    case "UPDATE_EMBED":
      if (!req.body.embed.id) return;

      const embed = req.body.embed;
      const checkEmbedId = await prisma.embeds.findUnique({
        where: {
          id: embed.id
        }
      })
      if (!checkEmbedId || checkEmbedId.guild !== req.body.guild_id) res.status(400).json({ error: "Invalid embed id" });
      query = await prisma.embeds.update({
        where: {
          id: embed.id
        },
        data: {
          name: embed.name,
          content: embed.content ?? undefined,
          embed: embed.embed ?? undefined,
          type: embed.type ?? undefined,
          reactions: !embed.reactions || Object.keys(embed.reactions).length === 0 ? null : JSON.stringify(embed.reactions)
        },
      });
      myReturn = await prisma.embeds.findMany({
        where: {
          guild: req.body.guild_id
        }
      })
      break;
    case "SEND_EMBED":
    case "EDIT_EMBED":
      if (!req.body.embed.id) return;

      query = await redis.publish("embed", signPublish(JSON.stringify({ user_id: userIdQuery.user, ...req.body })));
      myReturn = "success";
      break;
    case "UPDATE_VOICE_ONLINE":
    case "voice_online":
      if (!validateVoiceOnlineData(req.body.data)) {
        return res.status(400).json({
          error: "Invalid voice_online data format. Expected object with no_bots, hiddenChannels, and status array.",
          strings: ["invalid_voice_online_format"]
        });
      }
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { voice_online: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_ANTI_RAID":
    case "anti_raid":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { anti_raid: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_LEVELING":
    case "leveling":
      // Leveling is premium-only (Tier 1 & 2)
      const levelingPremium = await checkGuildPremiumStatus(req.body.guild_id, serverSettings.botnumber);
      if (!levelingPremium.allowed) {
        return res.status(403).json({ error: "The leveling system is a Premium feature.", strings: ["premium_required"] });
      }
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { leveling: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_LOGS":
    case "logs2":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { logs2: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_MOD":
    case "moderation":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { moderation: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_AUTOROLES":
    case "autoroles":
      if (
        serverSettings.botnumber > 1 &&
        serverSettings.protection &&
        serverSettings.protection.only_owner &&
        !guild.owner
      )
        return res.json({ error: "Owner only. my friend :-)", strings: ["contact_owner_allow"] });

      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { autoroles: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_SETTINGS":
    case "settings":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: {
          language: req.body.data.language || serverSettings.language || "en",
          prefix: String(req.body.data.prefix || serverSettings.prefix || "#")
            .replace(/\s/g, "")
            .trim(),
        },
      });
      break;
    case "UPDATE_LINK_SETTINGS":
    case "linksettings":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { linksettings: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_PROTECTION":
    case "protection":
      if (
        serverSettings.botnumber > 1 &&
        serverSettings.protection &&
        serverSettings.protection.only_owner &&
        !guild.owner
      )
        return res.json({ error: "Owner only. my friend :-)", strings: ["contact_owner_allow"] });

      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { protection: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_RR":
    case "reaction_roles":
      await redis.publish("reaction_roles", signPublish(JSON.stringify(req.body)));
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { reaction_roles: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_REDDIT":
    case "notifications_reddit":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { notifications_reddit: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_COLORS":
    case "colors":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { colors: JSON.stringify(req.body.data) },
      });
      break;
    case "SET_GUILD_WELCOME":
    case "welcome_2_settings":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { welcome_2_settings: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_MUSIC":
    case "music":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { music: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_TICKET_SETTINGS":
    case "ticket":
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { ticket: JSON.stringify(req.body.data) },
      });
      break;
    case "UPDATE_GUILD_MODULES":
    case "modules":
      if (
        serverSettings.botnumber > 1 &&
        serverSettings.protection &&
        serverSettings.protection.only_owner &&
        !guild.owner
      ) {
        logForDebugging(req.body.data.protection, serverSettings.modules.protection);
        if (
          req.body.data.protection !== serverSettings.modules.protection ||
          req.body.data.autoroles !== serverSettings.modules.autoroles
        )
          return res.status(403).json({ error: "Owner only. but nice try :-)", strings: ["contact_owner_allow"] });
      }
      let modules = { ...serverSettings.modules, ...req.body.data };
      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { modules: JSON.stringify(modules) },
      });
      myReturn = modules;
      break;
    case "UPDATE_COMMAND":
      let commands: { [key: string]: any } = {};
      let updateSlash = {};
      if (serverSettings.commands) commands = serverSettings.commands;

      if (req.body.data && req.body.data.command) {
        let myCommand = { ...req.body.data };
        delete myCommand.command;
        if (commands[req.body.data.command] && commands[req.body.data.command].enabled !== myCommand.enabled) {
          updateSlash = { slash_version: 0 };
        }
        commands[req.body.data.command] = myCommand;
      }

      // check aliases ---
      const checkAliases: string[] = [];
      const commandsKeys = Object.keys(commands);

      for (const key of commandsKeys.sort((a, b) =>
        a === req.body.data.command ? -1 : b === req.body.data.command ? 1 : 0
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

      query = await prisma.guild.update({
        where: { id: req.body.guild_id },
        data: { ...updateSlash, commands: JSON.stringify(commands) },
      });
      myReturn = commands;
      break;
  }

  if (req.body.method.endsWith("_RESPONSE")) {
    const responses = serverSettings.responses ? [...serverSettings.responses] : [];
    const myResponse = JSON.parse(JSON.stringify(req.body.data));
    const responsePremium = await checkGuildPremiumStatus(req.body.guild_id, serverSettings.botnumber);
    const responseLimit = responsePremium.allowed ? 0 : 10; // 0 = unlimited
    if (myResponse.constructor !== Object) return res.json({ error: "wtf" });

    logForDebugging(myResponse);

    if (req.body.method !== "DELETE_RESPONSE" && myResponse.response.some((r: string) => r.trim() === ""))
      return res.status(400).json({ error: "Response can't be empty", strings: ["auto_responder_response_required"] });

    if (req.body.method === "ADD_RESPONSE") {
      if (responseLimit > 0 && responses.length >= responseLimit) {
        const message = `You have reached the maximum response limit (${responseLimit}). 
        Your current response count is ${responses.length}. 
        To unlock higher limits and ensure uninterrupted access, please upgrade to BadBot Premium.`;

        const strings = (res.locals && res.locals.strings) || {};
        const key = "max_response_limit_reached";

        return res.status(400).json({
          error: `Maximum number of responses reached (${responseLimit})`,
          strings: strings[key] ? [key] : [message],
          message
        });
      }

      if (typeof myResponse.trigger === "undefined" || myResponse.trigger.trim() === "")
        return res.status(400).json({ error: "Trigger can't be empty", strings: ["trigger_required"] });
      if (responses.some((value) => value.trigger.trim() === myResponse.trigger.trim()))
        return res.status(400).json({ error: "already exists", strings: ["trigger_exists"] });

      responses.push(myResponse);
    }

    for (const index of responses.keys()) {
      if (!responses[index]?.trigger) responses.splice(index, 1); // DELETE RESPONSES WITH NO TRIGGER

      if (!myResponse.trigger || myResponse.trigger !== responses[index]?.trigger) continue;

      if (req.body.method === "EDIT_RESPONSE") {
        if (responseLimit > 0 && index >= responseLimit) {
          return res.status(400).json({
            error: "This response is disabled due to free plan limits. Upgrade to Premium to edit it.",
            strings: ["response_disabled_free_limit"]
          });
        }
        responses[index] = myResponse;
      }
      else if (req.body.method == "DELETE_RESPONSE") responses.splice(index, 1);
      break;
    }

    // Enforce disabled state based on premium status
    if (responseLimit > 0) {
      responses.forEach((r: any, i: number) => {
        if (i < responseLimit) {
          delete r.disabled;
        } else {
          r.disabled = true;
        }
      });
    } else {
      responses.forEach((r: any) => { delete r.disabled; });
    }

    query = await prisma.guild.update({
      where: { id: req.body.guild_id },
      data: { responses: JSON.stringify(responses) },
    });
  }

  if (!query) return res.status(404).json({ error: 404 });

  await prisma.panelLogs.create({
    data: {
      user: userIdQuery.user,
      guild: req.body.guild_id,
      action: `Updated ${req.body.method.replace("UPDATE_", "").replace("GUILD_", "").toLowerCase()} ${req.body.data && req.body.data.command ? "#" + req.body.data.command : ""
        }`,
      time: new Date(),
    },
  });

  await redis.unlink(`guild_${req.body.guild_id}`);
  return res.json(myReturn || { status: "success" });
});
