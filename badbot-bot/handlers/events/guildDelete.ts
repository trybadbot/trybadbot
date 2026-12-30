import { Guild } from 'eris';
import { redis } from '../../base/redis';
import getGuildSettings from '../../shared_functions';
import { database } from '../../base/prisma';
import updateServer from '../../assets/update_server';
import socket from '../../base/socket';
import countServers from '../../assets/count_servers';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export default async function guildDelete(guild: Guild | undefined) {
  if (!guild) {
    logger.warn('guildDelete event received but guild is undefined.');
    return;
  }
  let result;
  try {
    result = await getGuildSettings(guild.id);
    if (result.botnumber !== global.botnumber) return;
  } catch (err: unknown) {
    if (err instanceof Error) {
      logger.error(`Error getting guild settings: ${err.message}`);
    } else {
      logger.error('Unknown error occurred while getting guild settings');
    }
    return;
  }

  countServers(guild.shard?.id ?? 0);

  try {
    await database.guild.update({
      where: { id: guild.id },
      data: { botnumber: 1, deleted: new Date() },
    });
    await database.webhooks.deleteMany({ where: { guild: guild.id } });
    redis.unlink(`guild_${guild.id}`);
    redis.unlink(`data_${guild.id}`);
    redis.unlink(`playlists.${guild.id}.next`);
    redis.unlink(`playlists.${guild.id}.pos`);
    redis.unlink(`playlists.${guild.id}.prev`);
    await database.actions.updateMany({
      where: { guild: guild.id },
      data: { left: new Date() },
    });
  } catch (err: unknown) {
    if (err instanceof Error) {
      logger.error(`Error in guildDelete event: ${err.message}`);
    } else {
      logger.error('Unknown error occurred during guildDelete event');
    }
  }

  if (global.botnumber > 1 && guild.members.has('282859044593598464')) {
    try {
      await updateServer(guild, 1, result);
    } catch (err: unknown) {
      if (err instanceof Error) {
        logger.error(`Error updating server: ${err.message}`);
      } else {
        logger.error('Unknown error occurred while updating server');
      }
    }
  }

  socket.send(`guild_${guild.id}`, {
    type: 'guild',
    msg: {
      in: global.botnumber > 1 && guild.members.has('282859044593598464'),
      botnumber: 1,
    },
  });
}
