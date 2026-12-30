import { GuildResult } from './../types/guild_result.d';
import knownAliases from './known_aliases';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

type permission = { channel: boolean; permission: boolean | string } | boolean | string;

const command_allow = (
  msg: any,
  result: GuildResult,
  permission: permission = false,
  command: string,
  allowed_roles: string[] = [],
  module: string
  ) => {
  let oldCommand;
  const subCommand = msg.data?.options?.find((r: any) => r.type === 1)?.name;
  if(msg.data?.name === "mute" && subCommand === "voice") {
    oldCommand = "vmute";
  }
  if(msg.data?.name === "unmute" && subCommand === "voice") {
    oldCommand = "unvmute";
  }

  const settings = {
    enabled: true,
    enabledRoles: [],
    disabledRoles: [],
    disabledChannels: [],
    enabledChannels: [],
    ...result.commands[oldCommand || command],
  };

  if (!msg.data && !msg.content) return false;
  if (!command) return false;
  if (
    msg.data?.name === command ||
    msg.args?.[0] === `${msg.prefix}${command}` ||
    (typeof settings.aliases !== 'undefined' &&
      settings.aliases.length > 0 &&
      settings.aliases
        .filter(
          (a: any) =>
            !knownAliases.some(
              (k) =>
                k.aliases.map((o) => `${msg.prefix}${o}`).includes(a) ||
                k.arabic_aliases.map((o) => `${msg.prefix}${o}`).includes(a),
            ),
        )
        .map((alias: any) => alias.toLowerCase())
        .includes(msg.args?.[0])) ||
    (msg.args?.[0].includes(msg.prefix) &&
    knownAliases.some(
        (k) =>
          k.command === command &&
          [...k.aliases, ...k.arabic_aliases].map((a) => `${msg.prefix}${a}`).includes(msg.args?.[0]),
      ))
  ) {
    if (msg.args?.[0] === `${msg.prefix}${command}` && global.botnumber <= 2 && !msg.data && !msg.interactionCommand) {
      msg.reply({
        embed: { description: `**This command moved to Slash Commands \`/${command}\`.**` },
        components: [
          {
            type: 1,
            components: [
              {
                type: 2,
                label: 'More Info',
                style: 5,
                url: 'https://discord.com/blog/welcome-to-the-new-era-of-discord-apps?ref=probot',
              },
            ],
          },
        ],
      });
      return false;
    }
    let logIt = (ena = '') => {
      logger.info(
        `[#${command}${`#${command}` == msg.args?.[0] ? `` : ` - ${msg.args?.[0]}`}] ${ena} ..  Guild: ${
          msg.channel.guild.name
        }  (${msg.channel.guild.id}) Shard: ${msg.channel.guild.shard.id} Channel: ${msg.channel.name} (${
          msg.channel.id
        }) User: ${msg.member.username} (${msg.member.id})`,
      );
    //   log('info', {
    //     shard: msg.channel.guild.shard.id,
    //     type: 'command',
    //     status: ena,
    //     guild: msg.channel.guild.id,
    //     user: msg.member.id,
    //     command: command,
    //     full_message: msg.content,
    //     slash: Boolean(msg.data || msg.interactionCommand),
    //   });

    };
    if (typeof module !== 'undefined' && result.modules[module] === false) {
      logIt(`MODULE DISABLED`);
      if (msg.data || msg.interactionCommand)
        msg
          .reply({
            content: `:x: The module of the command is not enabled`,
            flags: 64,
          })
          .catch((err: any) => console.warn(err));
      return false;
    }
    if (!settings.enabled) {
      logIt(`DISABLED`);
      if (msg.data || msg.interactionCommand)
        msg
          .reply({
            content: `:x: This command is not enabled`,
            flags: 64,
          })
          .catch((err: any) => console.warn(err));
      return false;
    }
    if (
      settings.disabledChannels.length > 0 && settings.disabledChannels.includes(msg.channel.parentID) ||
      settings.disabledChannels.length > 0 && settings.disabledChannels.includes(msg.channel.id)
    ) {
      logIt(`CHANNEL DISABLED`);
      if (msg.data || msg.interactionCommand)
        msg
          .reply({
            content: `:x: This command disabled on #${msg.channel.name}`,
            flags: 64,
          })
          .catch((err: any) => console.warn(err));
      return false;
    }
    if (
      settings.enabledChannels.length > 0 && !settings.enabledChannels.includes(msg.channel.parentID) &&
      settings.enabledChannels.length > 0 && !settings.enabledChannels.includes(msg.channel.id)
    ) {
      logIt(`CHANNEL NOT ENABLED`);
      if (msg.data || msg.interactionCommand)
        msg
          .reply({
            content: `:x: This command is not enabled on #${msg.channel.name}`,
            flags: 64,
          })
          .catch((err: any) => console.warn(err));
      return false;
    }
    if (msg.member.id === msg.channel.guild.ownerID) {
      logIt(`OWNER SKIPING`);
      return true;
    }
    if (msg.member.permissions && msg.member.permissions.has('administrator')) {
      logIt(`Administrator SKIPING`);
      return true;
    }
    if (settings.disabledRoles.length > 0 && settings.disabledRoles.some((r: any) => msg.member.roles.includes(r))) {
      logIt(`ROLE DISABLED`);
      if (msg.data || msg.interactionCommand)
        msg
          .reply({
            content: `:x: You are not allowed to use this command`,
            flags: 64,
          })
          .catch((err: any) => console.warn(err));
      return false;
    }
    if (settings.enabledRoles.length > 0 && settings.enabledRoles.some((r: any) => msg.member.roles.includes(r))) {
      logIt(`ENABLED ROLE SKIPPING`);
      return true;
    }
    if (
      typeof permission === 'object' &&
      permission?.channel &&
      msg.channel.permissionsOf(msg.member.id) &&
      msg.channel.permissionsOf(msg.member.id).has(permission.permission)
    ) {
      logIt(`CHANNEL ${permission} SKIPPING`);
      return true;
    }
    if (permission && msg.member.permissions && msg.member.permissions.has(permission)) {
      logIt(`${permission} SKIPPING`);
      return true;
    }
    if (
      command !== 'bc' &&
      settings.enabledRoles.length === 0 &&
      allowed_roles.length > 0 &&
      allowed_roles.some((r) => r && msg.member.roles.includes(r))
    ) {
      logIt(`ALLOWED ROLE SKIPPING`);
      return true;
    }
    if (!permission && allowed_roles.length === 0 && settings.enabledRoles.length === 0) {
      logIt(`EVERYONE COMMAND`);
      return true;
    }

    if (msg.data || msg.interactionCommand) {
      // send message for slash command

      if (permission) {
        // permission
        msg
          .reply({
            content: `:x: This command requires \`${permission}\` permission.`,
            flags: 64,
          })
          .catch((err: any) => console.warn(err));
      } else {
        // not enabled roles
        msg
          .reply({
            content: `:x: You are not allowed to use this command.`,
            flags: 64,
          })
          .catch((err: any) => console.warn(err));
      }
    }
  }

  return false;
};

export default command_allow;
module.exports = command_allow;
