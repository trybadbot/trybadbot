import GuildAuditLogEntry from '../../../base/eris';
import bot from '../../../base/bot';
import logs from '../../../assets/logs';
import protection from '../../modules/protection';
import locale from '../../../assets/locale_bot/index';
import updateServer from '../../../assets/update_server';
import { EmbedField } from 'eris';
import timeFormat from 'humanize-duration';
import getGuildSettings from '../../../shared_functions';
import { database } from '../../../base/prisma';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export async function channelCreate(log: GuildAuditLogEntry) {
  let result = await getGuildSettings(log.guild.id);
  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;
  updateServer(log.guild);

  if (global.botnumber > 1 && ((result.logs2 && result.logs2['create_channel']) || result.protection)) {
    protection.limit(__, bot, result, 'channels', log.guild, log.user.id);
  }

  logs(
    'create_channel',
    {
      description: __('logs_channel_created', log.target?.name),
      footer: {
        icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
        text: `${log.user.username}`,
      },
      fields: [
        {
          name: __('logs_responsible_moderator'),
          value: log.user.mention,
          inline: true,
        },
        ...(log.reason
          ? [
              {
                name: __('logs_reason'),
                value: log.reason,
                inline: true,
              },
            ]
          : []),
      ],
    },
    result,
    log.guild
  );
}

export async function channelDelete(log: GuildAuditLogEntry) {
  // Check if this was a ticket channel and auto-close in DB
  try {
    const ticket = await database.ticket.findFirst({
      where: { channel_id: log.targetID, status: { in: ['open', 'claimed'] } }
    });

    if (ticket) {
      await database.ticket.update({
        where: { id: ticket.id },
        data: {
          status: 'deleted',
          closed_at: new Date(),
          close_reason: 'Channel manually deleted'
        }
      });
      logger.info(`[Tickets] Auto-closed ticket #${ticket.ticket_number} in guild ${log.guild.id} - channel deleted`);
    }
  } catch (err) {
    logger.error(`[Tickets] Error syncing ticket state on channel delete: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Check if this was a ticket channel and auto-close in DB
  try {
    const ticket = await database.ticket.findFirst({
      where: { channel_id: log.targetID, status: { in: ['open', 'claimed'] } }
    });

    if (ticket) {
      await database.ticket.update({
        where: { id: ticket.id },
        data: {
          status: 'deleted',
          closed_at: new Date(),
          close_reason: 'Channel manually deleted'
        }
      });
      logger.info(`[Tickets] Auto-closed ticket #${ticket.ticket_number} in guild ${log.guild.id} - channel deleted`);
    }
  } catch (err) {
    logger.error(`[Tickets] Error syncing ticket state on channel delete: ${err instanceof Error ? err.message : String(err)}`);
  }

  let result = await getGuildSettings(log.guild.id);
  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;
  updateServer(log.guild);

  if (global.botnumber > 1 && ((result.logs2 && result.logs2['delete_channel']) || result.protection)) {
    protection.limit(__, bot, result, 'channels', log.guild, log.user.id);
  }

  logs(
    'delete_channel',
    {
      // TODO: eris hack until we move to proper ts
      // @ts-expect-error eris hack until we move to proper ts
      description: __('logs_channel_deleted', log.before?.name),
      footer: {
        icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
        text: `${log.user.username}`,
      },
      fields: [
        {
          name: __('logs_responsible_moderator'),
          value: log.user.mention,
          inline: true,
        },
        ...(log.reason
          ? [
              {
                name: __('logs_reason'),
                value: log.reason,
                inline: true,
              },
            ]
          : []),
      ],
    },
    result,
    log.guild
  );
}

export async function channelUpdate(log: GuildAuditLogEntry) {
  let result = await getGuildSettings(log.guild.id);
  if (result.voice_online && result.voice_online.channel && log.targetID == result.voice_online.channel) return;

  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;
  updateServer(log.guild);

  if(!result.temp || log.target.parentID !== result.temp.parentID) protection.limit(__, bot, result, "channels", log.guild, log.user.id);

  const fields: EmbedField[] = [];
  // Required for update
  if (!log.before || !log.after) return;

  // TODO: remove casting when eris has better typings
  const before = log.before as Record<string, any>;
  const after = log.after as Record<string, any>;

  if (before.name !== after.name) {
    fields.push(
      {
        name: __("channel_old_name"),
        value: before.name || " ",
        inline: true,
      },
      {
        name: __("channel_new_name"),
        value: after.name || " ",
        inline: true,
      },
    );
  }

  if (before.nsfw !== after.nsfw) {
    fields.push({
      name: __("channel_nsfw"),
      value: after.nsfw ?? 'false',
      inline: true,
    });
  }

  if (before.topic !== after.topic) {
    fields.push(
      {
        name: __("channel_old_topic"),
        value: before.topic || " ",
        inline: true,
      },
      {
        name: __("channel_new_topic"),
        value: after.topic || " ",
        inline: true,
      },
    );
  }

  if (before.bitrate !== after.bitrate) {
    fields.push(
      {
        name: __("channel_old_bitrate"),
        value: before.bitrate || " ",
        inline: true,
      },
      {
        name: __("channel_new_bitrate"),
        value: after.bitrate || " ",
        inline: true,
      },
    );
  }

  if (before.rate_limit_per_user !== after.rate_limit_per_user) {
    fields.push(
      {
        name: __("channel_old_slowmode"),
        value: timeFormat(before.rate_limit_per_user * 1000, { language: result.language }),
        inline: true
      },
      {
        name: __("channel_new_slowmode"),
        value: timeFormat(after.rate_limit_per_user * 1000, { language: result.language }),
        inline: true
      }
    )
  }

  fields.push({
    name: __('logs_responsible_moderator'),
    value: `<@!${log.user.id}>`,
    inline: true,
  });
  if (log.reason) {
    fields.push({
      name: __('logs_reason'),
      value: log.reason,
      inline: true,
    });
  }

  logs(
    'update_channel',
    {
      description: __('logs_channel_updated', log.target.name ?? `<#${log.targetID}>`),
      fields,
      footer: {
        icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
        text: `${log.user.username}`,
      },
    },
    result,
    log.guild
  );
}
