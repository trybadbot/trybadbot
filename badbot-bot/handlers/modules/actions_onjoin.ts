import { GuildResult } from './../../types/guild_result.d';
import moment from 'moment';
import { database } from '../../base/prisma';
import { Guild, Member } from 'eris';
import { redis } from '../../base/redis_cache';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export default async function actionOnJoin(guild: Guild, member: Member, _result: GuildResult) {
  const mutedRole = guild.roles.find((r) => r.name === 'Muted');
  if (!mutedRole) return;

  const cacheKey = `action:${guild.id}:${member.id}:mute`;

  let action;
  let cacheHit = false;

  try {
    const cached = await redis.get(cacheKey);

    if (cached) {
      try {
        action = JSON.parse(cached);
        cacheHit = true;
        logger.info(`[ON_JOIN] Cache HIT for mute - ${guild.id}:${member.id}`);
      } catch (parseErr) {
        logger.warn(`[ON_JOIN] Malformed cache for mute - ${guild.id}:${member.id}: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}`);
        action = undefined;
      }
    } else {
      action = await database.actions.findUnique({
        where: {
          action_member_guild: {
            guild: guild.id,
            member: member.id,
            action: 'mute',
          },
        },
        select: {
          id: true,
          reason: true,
          time: true,
          action: true,
        },
      });

      if (!action?.time) {
        logger.info(`[ON_JOIN] No time found in mute action for ${member.id}, skipping`);
        return;
      }
    }

    if (!action) return;

    const now = new Date();
    const endTime = new Date(action.time);

    if (endTime <= now) {
      logger.info(`[ON_JOIN] Mute expired for ${member.id}, skipping role assignment`);
      return;
    }

    if (!cacheHit) {
      const ttlSec = Math.max(300, Math.floor((endTime.getTime() - now.getTime()) / 1000) + 300);
      await redis.setex(
        cacheKey,
        ttlSec,
        JSON.stringify({
          ...action,
          createdAt: Date.now(),
        }),
      );
      logger.info(`[ON_JOIN] Cached mute action for ${member.id} with TTL ${ttlSec}s`);
    }

    await guild.addMemberRole(
      member.id,
      mutedRole.id,
      `on_joined - REASON: ${action.reason || 'null'} ENDS ON: ${moment(endTime).format('YYYY-MM-DD HH:mm')}`,
    );

    logger.info(`[ON_JOIN] Mute role applied to ${member.id}`);
  } catch (err) {
    logger.error(`[ON_JOIN] Failed to apply mute: ${err instanceof Error ? err.message : String(err)}`);
  }
}