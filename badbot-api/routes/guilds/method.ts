import { redis } from '../../base/redis';
import { signPublish } from "../../_utils/internalSign";
import { io} from "../../index";
import { prisma } from '../../base/prisma';
import { checkGuildPremiumStatus } from '../../_utils/premium_check';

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

const acceptedMethods = [
  "voice_online",
  "anti_raid",
  "leveling",
  "logs2",
  "moderation",
  "autoroles",
  "settings",
  "linksettings",
  "protection",
  "reaction_roles",
  "notifications_reddit",
  "colors",
  "welcome_2_settings",
  "auto_mod",
  "music",
  "temp",
  "starboard",
  "ticket"
]

export default async function GuildMethod(req:any, res:any){

  if(!acceptedMethods.includes(req.params.method)) return res.status(404).json({error: 404});
  
  if(req.params.method === "reaction_roles") {
    await redis.publish("reaction_roles", signPublish(JSON.stringify({guild_id: req.params.guild_id, data: req.body})));
  }

  if (req.params.method === "colors") {
    await redis.publish("colors_roles", signPublish(JSON.stringify({ guild_id: req.params.guild_id, data: req.body })))
  }

  
  if(["protection"].includes(req.params.method)) {
    if (
      res.locals.serverSettings.botnumber > 1 &&
      res.locals.serverSettings.protection &&
      res.locals.serverSettings.protection.only_owner &&
      !res.locals.guild.owner
    )
      return res.status(403).json({ error: "Owner only. my friend :-)", strings: ["contact_owner_allow"]});

  }

  // Leveling is premium-only (Tier 1 & 2)
  if (req.params.method === "leveling") {
    const premiumStatus = await checkGuildPremiumStatus(req.params.guild_id, res.locals.serverSettings.botnumber);
    if (!premiumStatus.allowed) {
      return res.status(403).json({ error: "The leveling system is a Premium feature.", strings: ["premium_required"] });
    }
  }

  // Validate voice_online data format
  if (req.params.method === "voice_online") {
    if (!validateVoiceOnlineData(req.body)) {
      return res.status(400).json({
        error: "Invalid voice_online data format. Expected object with no_bots, hiddenChannels, and status array.",
        strings: ["invalid_voice_online_format"]
      });
    }
  }
  
    await prisma.guild.update({
        where: { id: req.params.guild_id },
        data: { [req.params.method]: JSON.stringify(req.body) },
      });

      await prisma.panelLogs.create({
        data: {
        user: res.locals.user_id,
        guild: req.params.guild_id,
        action: `Updated ${req.params.method} module`,
        }
      });

      await redis.unlink(`guild_${req.params.guild_id}`);

      res.json({success : true});

      
      io.to(`guild_${req.params.guild_id}`).emit("guild", {id: req.params.guild_id, [req.params.method]: req.body });
      if(req.params.method === "auto_mod") { //TODO: SEND DATA INSTED OF GUILD ID
        redis.publish("automod_updated", signPublish(JSON.stringify(req.params.guild_id)));
      }
}