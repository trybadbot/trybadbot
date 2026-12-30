import { GuildChannel } from 'eris';
import bot from '../../base/bot';
import updateServer from '../../assets/update_server';
import getGuildSettings from '../../shared_functions';

export default async function channelUpdate(channel: GuildChannel) {
  if (!channel.guild) return;
  if (!bot.guilds.has(channel.guild.id)) return;

  const result = await getGuildSettings(channel.guild.id);

  if (result.botnumber !== global.botnumber || result.blacklist) return;

  updateServer(channel.guild, global.botnumber, result);
}
