import GuildAuditLogEntry from '../../../base/eris';
import bot from '../../../base/bot';
import logs from '../../../assets/logs';
import protection from '../../modules/protection';
import locale from '../../../assets/locale_bot/index';
import { Member } from 'eris';
import getGuildSettings from '../../../shared_functions';

export async function guildBanAdd(log: GuildAuditLogEntry) {
  const user = (log.target as Member | undefined)?.user ?? (await bot.getUser(log.targetID).catch(() => undefined));
  if (!user) return;

  let result = await getGuildSettings(log.guild.id);
  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  if (global.botnumber > 1) {
    protection.limit(__, bot, result, 'ban', log.guild, log.user.id);
  }

  logs(
    'ban_member',
    {
      description: __('logs_banned_from_server', user.mention),
      thumbnail: {
        url: user.avatarURL || user.defaultAvatarURL,
      },
      author: {
        name: `${user.username}`,
        icon_url: user.avatarURL || user.defaultAvatarURL,
      },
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

export async function guildBanRemove(log: GuildAuditLogEntry) {
  const user = (log.target as Member | undefined)?.user ?? (await bot.getUser(log.targetID).catch(() => undefined));
  if (!user) return;

  if (!bot.guilds.has(log.guild.id)) return;
  let result = await getGuildSettings(log.guild.id);
  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber || result.blacklist) return;

  logs(
    'unban_member',
    {
      description: __('logs_unbanned', user.mention),
      thumbnail: {
        url: user.avatarURL || user.defaultAvatarURL,
      },
      author: {
        name: `${user.username}`,
        icon_url: user.avatarURL || user.defaultAvatarURL,
      },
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
