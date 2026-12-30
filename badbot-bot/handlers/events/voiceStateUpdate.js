const { default: getGuildSettings } = require('../../shared_functions');
const bot = require("../../base/bot");
const locale = require("../../assets/locale_bot/index");
const { database } = require('../../base/prisma');
const redis = require("../../base/redis_cache").redis;
const moment = require('moment');
const { Logger } = require('@ayanaware/logger');
const limiter = require("../../base/limiter");
const logs = require("../../assets/logs").default;
const logger = Logger.get();

const ACTION_KEY = (actionId, actionType, botnumber, timestamp) =>
  `action:${actionId}:${actionType}:bot:${botnumber}:${timestamp}`;

async function checkExistingVMute(member) {
  const keys = await redis.keys(`action:*:vmute:bot:${global.botnumber}:*`);
  for (const key of keys) {
    const val = await redis.get(key);
    if (!val) continue;

    let action;
    try {
      action = JSON.parse(val);
    } catch (e) {
      logger.warn(`[voiceStateUpdate] unparseable JSON: ${val}`);
      continue;
    }

    if (action.member === member.id && action.guild === member.guild.id) {
      return { action, key };
    }
  }
  return null;
}

module.exports = async (member, oldState) => {
  if (!member?.guild || !bot.guilds.has(member.guild.id)) return;

  const muteChanged = member.voiceState.mute !== oldState.mute;
  const deafChanged = member.voiceState.deaf !== oldState.deaf;

  if (!muteChanged && !deafChanged) return;

  const result = await getGuildSettings(member.guild.id);
  const __ = locale(result.language || "en");
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  // Handle vmute action tracking (only for mute changes)
  if (muteChanged) {
    const isNowMuted = member.voiceState.mute === true && oldState.mute === false;
    const isNowUnmuted = member.voiceState.mute === false && oldState.mute === true;

    if (isNowMuted) {
      const existing = await checkExistingVMute(member);
      if (existing) return existing.action;
    }

    if (isNowUnmuted) {
      try {
        const existing = await checkExistingVMute(member);
        if (existing) {
          await redis.del(existing.key);
          await database.actions.delete({
            where: {
              action_member_guild: {
                member: member.id,
                guild: member.guild.id,
                action: "vmute",
              },
            },
          });
        } else {
          await database.actions.deleteMany({
            where: {
              member: member.id,
              guild: member.guild.id,
              action: "vmute",
            },
          });
        }
      } catch (err) {
        logger.error(err);
      }
    }

    if (isNowMuted && result.moderation?.voice_mute == 1) {
      const time = moment()
        .add(parseInt(result.moderation.voice_mute_time), result.moderation.voice_mute_duration)
        .toDate();

      const existing = await checkExistingVMute(member);
      if (existing) return existing.action;

      const action = await database.actions.upsert({
        where: {
          action_member_guild: {
            action: "vmute",
            member: member.id,
            guild: member.guild.id
          }
        },
        update: {
          time,
          reason: "manual mute",
          botnumber: global.botnumber
        },
        create: {
          action: "vmute",
          member: member.id,
          guild: member.guild.id,
          time,
          reason: "manual mute",
          botnumber: global.botnumber
        },
        select: {
          id: true
        }
      });
      // Clear any negative cache
      await redis.del(`action:vmute:${member.guild.id}:${member.id}`);

      const timestamp = Date.now();
      const key = ACTION_KEY(action.id, "vmute", global.botnumber, timestamp);
      const ttl = Math.max(300, Math.floor((new Date(time).getTime() - Date.now()) / 1000));

      await redis.set(
        key,
        JSON.stringify({
          member: member.id,
          guild: member.guild.id,
          action: "vmute",
          time,
          reason: "manual mute",
          createdAt: timestamp
        }),
        "EX",
        ttl
      );
    }
  }

  // Logging (triggers on mute OR deaf changes)
  if (oldState && member && member.guild) {
    if (!result.logs2 || !result.logs2["voice_state"] || !result.logs2["voice_state"].enabled) return;

    const logObject = { fields: [] };

    if (muteChanged) {
      logObject.fields.push({
        name: __("logs_voicestate_server_mute"),
        value: `**${member.voiceState.mute ? "True" : "False"}**\n`,
      });
    }

    if (deafChanged) {
      logObject.fields.push({
        name: __("logs_voicestate_server_deafen"),
        value: `**${member.voiceState.deaf ? "True" : "False"}**\n`,
      });
    }

    if (
      global.botnumber > 2 &&
      member.guild.me.permissions.has("viewAuditLogs") &&
      member.guild.me.permissions.has("manageGuild")
    ) {
      let auditLog = await limiter.auditLog
        .key(member.guild.id)
        .schedule({ expiration: 120 * 1000 }, () => member.guild.getAuditLogs(1, undefined, 24));

      const entry = auditLog?.entries?.[0];

      if (entry?.targetID === member.id) {
        logObject.fields.push({
          name: __("logs_responsible_moderator"),
          value: entry.user.mention,
          inline: true,
        });

        if (entry.reason) {
          logObject.fields.push({
            name: __("logs_reason"),
            value: entry.reason,
            inline: true,
          });
        }

        logObject.footer = {
          icon_url: entry.user.avatarURL || entry.user.defaultAvatarURL,
          text: `${entry.user.username}`,
        };
      }
    }

    logs(
      "voice_state",
      {
        description: __("logs_voicestate_updated", member.mention),
        author: {
          name: `${member.username}`,
          icon_url: member.avatarURL || member.defaultAvatarURL,
        },
        ...logObject,
      },
      result,
      member.guild
    );
  }
};
