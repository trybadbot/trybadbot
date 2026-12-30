import { Member, VoiceChannel } from "eris";
import bot from '../../base/bot';
import logs from '../../assets/logs';
import moment from 'moment';
import locale from '../../assets/locale_bot/index';
import { database } from '../../base/prisma';
import { GuildResult } from "../../types/guild_result";
import getGuildSettings from '../../shared_functions';
import { join } from '../modules/temp';
import { redis } from "../../base/redis_cache";
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export default async function voiceChannelJoin(member: Member, channel: VoiceChannel) {
  if (!member?.guild || !bot.guilds.has(member.guild.id)) return;

  const result: GuildResult = await getGuildSettings(channel.guild.id);
  const __: any = locale(result.language || "en");

  if (result.botnumber !== global.botnumber || result.blacklist) return;

  require('../modules/voice_online.js')(channel, result, bot.user.id);
  join(member, channel, result);

  logs(
    "voice_joined",
    {
      description: __("logs_voice_joined", member.mention, channel.name),
      author: {
        name: `${member.username}`,
        icon_url: member.avatarURL || member.defaultAvatarURL,
      },
    },
    result,
    channel.guild
  );

  if (member.bot) return;

  try {
    const cacheKey = `action:vmute:${member.guild.id}:${member.id}`;
    const cached = await redis.get(cacheKey);

    let userAction: any = null;

    // --- NEGATIVE CACHE ---
    if (cached === "none") {
      logger.info(`[VOICE_JOIN] Negative cache HIT for ${member.id}, skipping DB`);
      return;
    }

    // --- CACHE PARSE ---
    if (cached) {
      try {
        userAction = JSON.parse(cached);
        logger.info(`[VOICE_JOIN] Cache HIT for ${member.id}`);
      } catch (err) {
        logger.warn(`[VOICE_JOIN] Failed to parse cache for ${member.id}: ${String(err)}`);
      }
    }

    // --- EXPIRED CACHE CLEANUP ---
    if (userAction && new Date(userAction.time) < new Date()) {
      await redis.del(cacheKey);
      logger.info(`[VOICE_JOIN] Expired vmute in cache for ${member.id}, cleaned.`);
      return;
    }

    // --- DB QUERY IF CACHE MISS ---
    if (!userAction) {
      logger.info(`[VOICE_JOIN] Cache MISS for ${member.id}, querying DB...`);

      userAction = await database.actions.findFirst({
        where: {
          guild: member.guild.id,
          member: member.id,
          action: "vmute",
        },
        orderBy: {
          time: 'desc'
        }
      });

      if (userAction) {
        const now = Date.now();
        const endTime = new Date(userAction.time).getTime();
        const ttl = Math.max(300, Math.floor((endTime - now) / 1000) + 300);

        await redis.setex(
          cacheKey,
          ttl,
          JSON.stringify({
            ...userAction,
            createdAt: now,
          })
        );

        logger.info(`[VOICE_JOIN] Cached vmute action for ${member.id} with TTL ${ttl}s`);
      } else {
        // --- NEGATIVE CACHE ---
        const negTtl = 60 * 60 * 96; // 96 hours
        await redis.setex(cacheKey, negTtl, "none");
        logger.info(`[VOICE_JOIN] No vmute found for ${member.id}, negative cache set for ${negTtl}s`);
        return;
      }
    }

    // --- SYNC DELAY (Discord state refresh) ---
    await new Promise((r) => setTimeout(r, 1000));

    // --- REFRESH MEMBER STATE ---
    const updatedMember = member.guild.members.get(member.id) || member;
    const isMuted = updatedMember.voiceState?.mute;
    const hasChannel = updatedMember.voiceState?.channelID;

    // --- DOUBLE MUTE PREVENTION ---
    if (isMuted && userAction.action === "vmute") {
      logger.info(`[VOICE_JOIN] ${member.id} already muted, skipping reapply.`);
      return;
    }

    // --- ACTION LOGIC ---
    const actionExpired = userAction.time && new Date(userAction.time) < new Date();

    if (actionExpired) {
      if (isMuted) {
        await member
          .edit({ mute: false }, `TIME ENDED.`)
          .catch(() => {});
        await database.actions.delete({ where: { id: userAction.id } }).catch(() => {});
        await redis.del(cacheKey);
        logger.info(`[VOICE_JOIN] VMute expired for ${member.id}, unmuted and cleaned.`);
      }
      return;
    }

    // --- APPLY MUTE IF ACTIVE ---
    if (userAction.action === "vmute" && hasChannel && !isMuted) {
      await member
        .edit(
          { mute: true },
          `REASON: ${userAction.reason} | ENDS ON: ${moment(userAction.time).format("YYYY-MM-DD HH:mm")}`
        )
        .catch(() => {});
      logger.info(`[VOICE_JOIN] VMute applied to ${member.id}`);
    }
  } catch (err) {
    logger.error("[VOICE_JOIN] DB or Redis error:", String(err));
  }
}
