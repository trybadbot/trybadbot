import handleReactionRole from "../modules/reaction_roles";
import getGuildSettings from '../../shared_functions';
import locale from '../../assets/locale_bot/index';
import { Message, TextChannel } from "eris";
import { GuildResult } from "../../types/guild_result";
import { handleStarboardRemove } from "../modules/starboard";

export default async function messageReactionRemove(msg: Message<TextChannel>, emoji: any, memberID: string) {
  // Ignore DMs
  if (!msg.channel.guild) return;
  let result: GuildResult = await getGuildSettings(msg.channel.guild.id);
  if(result.botnumber !== global.botnumber || result.blacklist) return;
  let __ = locale(result.language || "en");
  // Ignore bots reacting
  if (!memberID) return;
  handleReactionRole(msg, emoji, memberID, result, __, "take");
  handleStarboardRemove(msg, memberID, emoji, result);
};
