import { Message, Member, TextChannel } from 'eris';
import locale from '../../assets/locale_bot/index';
import handleReactionRole from "../modules/reaction_roles";
import getGuildSettings from '../../shared_functions';
import { GuildResult } from '../../types/guild_result';
import { handleStarboardAdd } from '../modules/starboard';

export default async function messageReactionAdd(msg: Message<TextChannel>, emoji: any, member: Member){
  // Ignore DMs
  if (!msg.channel.guild) return;
  let result: GuildResult = await getGuildSettings(msg.channel.guild.id);
  if(result.botnumber !== global.botnumber || result.blacklist) return;
  let __ = locale(result.language || "en");
  // Ignore bots reacting
  if (!member || member.bot) return;
  handleReactionRole(msg, emoji, member.id, result , __, "give");
  handleStarboardAdd(msg, member, emoji, result);
};
