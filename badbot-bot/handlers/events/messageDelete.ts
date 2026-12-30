import { GuildTextableWithThread, Message, PossiblyUncachedMessage } from 'eris';
import bot from '../../base/bot';
import logs from '../../assets/logs';
import AutoDelete from '../../assets/auto_delete';
import locale from '../../assets/locale_bot/index';
import limiter from '../../base/limiter';
import databaseService from '../../services/database';
import getGuildSettings from '../../shared_functions';

export async function messageDelete(msg: PossiblyUncachedMessage & { deleted?: boolean; }) {
  msg.deleted = true;
  // @ts-expect-error js hack will handle uncached and cached message here since eris doesnt give a typeguard.
  if (!msg.channel.guild) return;

  // Reason proprety is hacked in in certain features prior to deleting.
  const message = msg as Message<GuildTextableWithThread> & { reason?: string; };

  if (!bot.guilds.has(message.channel.guild.id)) return;
  let result = await getGuildSettings(message.channel.guild.id);
  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;
  if (message.author && message.author.id === bot.user.id) await databaseService.sentEmbeds.delete(message.id).catch(() => {});

  AutoDelete.event(message);
  if (message.content && message.author && message.channel.guild) {
    if (!result.logs2 || !result.logs2['delete_messages'] || !result.logs2['delete_messages'].enabled) return;
    let logObject = {};
    if (message.reason) {
      logObject['fields'] = [
        {
          name: __('logs_responsible_moderator'),
          value: bot.user.mention,
          inline: true,
        },
        {
          name: __('logs_reason'),
          value: message.reason,
          inline: true,
        },
      ];
    } else if (
      global.botnumber > 1 &&
      message.channel.guild.me.permissions.has('viewAuditLogs') &&
      message.channel.guild.me.permissions.has('manageGuild')
    ) {
      let AuditLog = await limiter.auditLog
        .key(message.channel.guild.id)
        .schedule({ expiration: 120 * 1000 }, () => message.channel.guild.getAuditLogs(2));
      let auditEntry =
        AuditLog.entries[0] && AuditLog.entries[0].actionType === 72
          ? AuditLog.entries[0]
          : AuditLog.entries[1] && AuditLog.entries[1].actionType === 72
          ? AuditLog.entries[1]
          : null;
      if (AuditLog && AuditLog.entries && auditEntry && auditEntry.targetID === message.author.id) {
        logObject['fields'] = [
          {
            name: __('logs_responsible_moderator'),
            value: auditEntry.user.mention,
            inline: true,
          },
        ];
        if (auditEntry.reason)
          logObject['fields'].push({
            name: __('logs_reason'),
            value: auditEntry.reason,
            inline: true,
          });
        logObject['footer'] = {
          icon_url: auditEntry.user.avatarURL || auditEntry.user.defaultAvatarURL,
          text: `${auditEntry.user.username}`,
        };
      }
    }
    logs(
      'delete_messages',
      {
        description: __('logs_message_deleted', message.author.mention, message.channel.mention, message.content),
        author: {
          name: `${message.author.username}`,
          icon_url: message.author.avatarURL || message.author.defaultAvatarURL,
        },
        ...logObject,
      },
      result,
      message.channel.guild,
    );
  }
}
