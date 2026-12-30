import { BadbotInteractionCommand } from './../../base/bot';
import { GuildResult } from '../../types/guild_result';
import { Member } from 'eris';
import bot from '../../base/bot';
import { redis } from '../../base/redis';
import locale from '../../assets/locale_bot/index';
import { database } from '../../base/prisma';
import { AUDIT_LOG_EVENT_HANDLERS } from './auditlogs';
import GuildAuditLogEntry from '../../base/eris';
import titleCommand from '../utility/title'
import warnCommand, { wait } from '../mod/warn';
import getGuildSettings from '../../shared_functions';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

const APPLICATIONS = `/applications`;
const APPLICATION = (clientID: string) => `${APPLICATIONS}/${clientID}`;
const APPLICATION_COMMANDS = (clientID: string) => `${APPLICATION(clientID)}/commands`;
const APPLICATION_COMMAND = (clientID: string, commandID: string) => `${APPLICATION_COMMANDS(clientID)}/${commandID}`;
const APPLICATION_GUILD = (clientID: string, guildID: string) => `${APPLICATION(clientID)}/guilds/${guildID}`;
const APPLICATION_GUILD_COMMANDS = (clientID: string, guildID: string) =>
  `${APPLICATION_GUILD(clientID, guildID)}/commands`;
const APPLICATION_GUILD_COMMAND = (clientID: string, guildID: string, commandID: string) =>
  `${APPLICATION_GUILD_COMMANDS(clientID, guildID)}/${commandID}`;
const INTERACTIONS = `/interactions`;
const INTERACTION = (id: string) => `${INTERACTIONS}/${id}`;
const INTERACTION_ID_TOKEN_CALLBACK = (id: string, token: string) => `${INTERACTION(id)}/${token}/callback`;

export const SlashCommandOptionType = {
  SUB_COMMAND: 1,
  SUB_COMMAND_GROUP: 2,
  STRING: 3,
  INTEGER: 4,
  BOOLEAN: 5,
  USER: 6,
  CHANNEL: 7,
  ROLE: 8,
};
export const InteractionResponseType = {
  PONG: 1,
  ACKNOWLEDGE: 2,
  CHANNEL_MESSAGE: 3,
  CHANNEL_MESSAGE_WITH_SOURCE: 4,
  ACK_WITH_SOURCE: 5,
};
export const handler = async (packet: any) => {
  if (!packet.t) return;

  const data = packet.d;

  if (!data.guild_id) return;

  const guild = bot.guilds.get(data.guild_id);
  if (!guild) return;


  if (packet.t === 'GUILD_AUDIT_LOG_ENTRY_CREATE') {
    // Make sure the users are in cache before making the entry object
    await bot.getUser(data.user_id);
    if(data.action_type > 20 && data.action_type < 30 ) {
       bot.getUser(data.target_id) 
    }

    const log = new GuildAuditLogEntry(data, guild);
    const handler = AUDIT_LOG_EVENT_HANDLERS.get(log.actionType);
    if (handler) return handler(log);
	
    return;
    // return logger.info('AUDIT LOG ENTRY ACTION TYPE NOT HANDLED', log.actionType);
  }

  if (packet.t === 'INTERACTION_CREATE') {
    // logger.info(`DATA FROM rawWs ${data}`);
    // logger.info(`DATA FROM rawWs ${data.data}`);
    // if(data.data.options) logger.info(`${DATA FROM rawWs ${data.data.options[0].options}`);

    let result: Partial<GuildResult> = { language: 'en', prefix: '#' };

    // Everything from here to the command's own ack runs inside Discord's 3s interaction window.
    const receivedAt = Date.now();

    // ADD MEMBER TO CACHE
    result = await getGuildSettings(guild.id);
    if (result.name !== guild.name) {
		logger.info(`GUILD NAME UPDATED from ${result.name} TO ${guild.name}`);
      // Cosmetic write — never block the interaction on it. Invalidate only once it has landed,
      // otherwise the next read re-caches the stale name anyway.
      database.guild
        .update({ where: { id: guild.id }, data: { name: guild.name } })
        .then(() => redis.del(`guild_${guild.id}`))
        .catch((err: any) => logger.warn(`[rawWS] guild name update failed for ${guild.id}: ${err?.message || err}`));
    }

    const settingsMs = Date.now() - receivedAt;
    if (settingsMs > 1000)
      logger.warn(`[rawWS] guild settings took ${settingsMs}ms for ${guild.id} — eating the 3s interaction ack budget`);

    let __ = locale(result.language || 'en');

    if (data.type === 3) {
      // components
      if (!data.member || !guild.members) {
        logger.warn(`[rawWS] Missing member data or guild.members cache for guild ${guild.id}`);
        return;
      }
      let member = guild.members.add(new Member(data.member, guild, guild.client));
      if (['mute', 'vmute', 'ban', 'timeout', 'reason_cancel'].includes(data.data.custom_id)) {
        require('../../assets/time_reasons').await(member, data.channel_id, data.data, result);
      }
      if (['warn', 'warn_reason_cancel'].includes(data.data.custom_id))
        wait(__, member, data.channel_id, data.data, result as GuildResult);
      return;
    }
    if (data.type === 2) {
      const msg = new BadbotInteractionCommand({ ...data, interactionCommand: true }, result.prefix || '#', bot);
      //msg.channel.messages.add(msg); // add to messages

      require('../utility/invite')(msg, result);
      if (result.blacklist) return msg.reply({ content: `:x: This server is blacklisted`, flags: 64 });
      if (result.botnumber !== global.botnumber)
        return msg.reply({ content: `:x: There is another bot being used for this server`, flags: 64 });

      // colors
      require('../modules/colors')(__, msg, result);

      // MOD
      require('../mod/prefix')(msg, result);
      require('../mod/kick')(msg, result, __);
      require('../mod/setnick')(msg, result, __);
      require('../mod/slowmode')(msg, result, __);
      require('../mod/unvmute')(msg, result, __);
      require('../mod/untimeout')(msg, result, __);
      require('../mod/warnings')(msg, result, __);
      require('../mod/setcolor')(msg, result, __);
      warnCommand(msg, result as GuildResult, __ as Function);
      // require('../mod/role')(msg,result,__);
      require('../mod/vkick')(msg, result, __);
      require('../mod/move')(msg, result, __);
      // require('../mod/ban')(msg,result,__);
      require('../mod/timeout')(msg, result, __);
      require('../mod/unban')(__, msg, result);
      // require('../mod/mute')(msg,result,__);
      require('../mod/vmute')(msg, result, __);
      require('../mod/reset').newMsg(msg, result, __);
      require('../mod/lock')(__, msg, result);
      require('../mod/unlock')(__, msg, result);
      require('../mod/setlang')(msg, result, __);
      require('../mod/rolekick')(msg, result, __);
      // Utility
      require('../utility/profile')(msg, result, __);
      require('../utility/roll')(msg, result, __);
      require('../utility/short')(msg, result, __);
      require('../utility/server')(msg, result, __);
      require('../utility/credits')(__, msg, result);
      //require('../utility/count_xp')(msg,result);
      require('../utility/rep')(msg, result, __);
      require('../utility/user')(__, msg, result);
      require('../utility/avatar')(msg, result, __);
      titleCommand(msg, __);
      require('../utility/vote')(msg, result, __);
      // leveling
      require('../leveling/rank')(__, msg, result);
      require('../leveling/setxp')(msg, result, __);
      require('../leveling/setlevel')(msg, result, __);

      require('../modules/temp').commands(msg, result, __);
      require('../vip')(__, msg, result);

      return;
    }
  }
};
export function fetchGuildCommands(guildID: string) {
  return bot.requestHandler.request('GET', APPLICATION_GUILD_COMMANDS(bot.user.id, guildID), true);
}
export function fetchCommands() {
  return bot.requestHandler.request('GET', APPLICATION_COMMANDS(bot.user.id), true);
}
export function updateGlobalCommands(commandsData: any) {
  return bot.requestHandler.request('PUT', APPLICATION_COMMANDS(bot.user.id), true, commandsData);
}
export function createGuildCommand(guildID: any, commandData: any) {
  return bot.requestHandler.request('POST', APPLICATION_GUILD_COMMANDS(bot.user.id, guildID), true, commandData);
}
export function updateGuildCommands(guildID: any, commandsData: any) {
  return bot.requestHandler.request('PUT', APPLICATION_GUILD_COMMANDS(bot.user.id, guildID), true, commandsData);
}
export function createCommand(commandData: any) {
  return bot.requestHandler.request('POST', APPLICATION_COMMANDS(bot.user.id), true, commandData);
}
export function deleteGuildCommand(guildID: any, commandID: any) {
  return bot.requestHandler.request('DELETE', APPLICATION_GUILD_COMMAND(bot.user.id, guildID, commandID), true);
}
export function deleteCommand(commandID: string) {
  return bot.requestHandler.request('DELETE', APPLICATION_COMMAND(bot.user.id, commandID), true);
}
export function respond(payload: any, body: any) {
  return bot.requestHandler.request('POST', INTERACTION_ID_TOKEN_CALLBACK(payload.id, payload.token), true, {
    type: module.exports.InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    // SPREAD BELOW TYPE SO WE CAN OVERRIDE THE TYPE IF NEEDED IN COMMAND
    ...body,
  });
}
