import bot from '../../base/bot';
import logs from '../../assets/logs';
import { redis } from '../../base/redis';
import { setDailyStatsTTL } from '../../base/redis_utils';
import locale from '../../assets/locale_bot/index';
import socket from '../../base/socket';
import { Guild, Member } from 'eris';
import getGuildSettings, { checkGuildForUpdate } from '../../shared_functions';

export default async function guildMemberRemove(guild: Guild, member: Member) {
  if (!member?.guild || !bot.guilds.has(member.guild.id)) return;

  let result = await getGuildSettings(guild.id);
  let __ = locale(result.language || 'en') as Function;
  if (result.botnumber !== global.botnumber) return;

  if (result.blacklist) return;
  require('../modules/leave.js')(guild, member, result);
  if (member.voiceState && member.voiceState.channelID && guild.channels.has(member.voiceState.channelID))
    require('../modules/temp').leave(member, guild.channels.get(member.voiceState.channelID), result);
  if (member.banned) return; //skip ban on leave event.
  if (!member.user) return;

  logs(
    'member_left',
    {
      description: __('logs_member_left', member.user.mention),
      thumbnail: {
        url: member.user.avatarURL || member.user.defaultAvatarURL,
      },
      author: {
        name: `${member.user.username}`,
        icon_url: member.user.avatarURL || member.user.defaultAvatarURL,
      },
    },
    result,
    guild
    );
  await checkGuildForUpdate(guild);
  redis.hincrby(`daily_${guild.id}`, `left`, 1);
  redis.hset(`daily_${guild.id}`, `members`, guild.memberCount);
  setDailyStatsTTL(guild.id);
  socket.sendDailyStats(guild.id);
}
