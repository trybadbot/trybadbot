import { GuildAuditLogEntry, Member } from 'eris';
import bot from '../../../base/bot';
import logs from '../../../assets/logs';
import protection from '../../modules/protection';
import locale from '../../../assets/locale_bot/index';
import getGuildSettings from '../../../shared_functions';

export async function kickMemberHandler(log: GuildAuditLogEntry) {
  const user = (log.target as Member | undefined)?.user ?? await bot.getUser(log.targetID).catch(() => undefined);
  if (!user) return;

  let result = await getGuildSettings(log.guild.id);
  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber) return;
  if (result.blacklist) return;

  let logObject = {};
  // await wait(1000);
  if (global.botnumber > 1) {
    protection.limit(__, bot, result, 'kick', log.guild, log.user.id);
  }
  logObject['fields'] = [
    {
      name: __('logs_responsible_moderator'),
      value: log.user.mention,
      inline: true,
    },
  ];
  if (log.reason)
    logObject['fields'].push({
      name: __('logs_reason'),
      value: log.reason,
      inline: true,
    });
  logObject['footer'] = {
    icon_url: log.user.avatarURL || log.user.defaultAvatarURL,
    text: `${log.user.username}`,
  };
  logs(
    'kick_member',
    {
      description: __('logs_member_kicked', user.mention),
      thumbnail: {
        url: user.avatarURL || user.defaultAvatarURL,
      },
      author: {
        name: `${user.username}#${user.discriminator}`,
        icon_url: user.avatarURL || user.defaultAvatarURL,
      },
      ...logObject,
    },
    result,
    log.guild
  );
}
