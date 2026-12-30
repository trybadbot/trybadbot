import { CommandInteraction, TextChannel } from "eris";
import { GuildResult } from "../../types/guild_result";
import checkAllow from '../../assets/command_allow';
import moment from 'moment';
import protection from "../modules/protection";
import AutoDelete from "../../assets/auto_delete";
import interactions from '../../assets/interactions';
import { canGive } from '../../assets/functions';
import { database } from "../../base/prisma";
import Logger from '@ayanaware/logger';

const logger = Logger.get();
export default async function MuteCommand(interaction: CommandInteraction<TextChannel>, result: GuildResult, __: Function) {
  if (checkAllow(interaction, result, 'administrator', 'mute', result.moderation.roles, 'mod') === true) {
    const response: string[] = [];

    // Find the muted role in the server
    const mutedRole =
      interaction.channel.guild.roles.find((r) => r.name === 'Muted') ||
      (await interaction.channel.guild.createRole({ name: 'Muted', permissions: 0 }, 'Mute command setup.'));

    const muteUser = async (interaction: CommandInteraction<TextChannel>, time: any, target: any, reason: string, punishTime: any, no_message?: boolean) => {
      if (!mutedRole) return;
      if (
        !interaction.channel.guild.me.permissions.has('manageRoles') ||
        interaction.channel.guild.me.position <= mutedRole.position
      ) {
        return interactions.embedMessage(interaction, __('role_couldnt_change_description')).then((newinteraction: CommandInteraction<TextChannel>) => {
          AutoDelete.register(interaction, newinteraction, result.commands['mute']);
        });
      }
      if (!canGive(mutedRole)) {
        mutedRole.edit({ permissions: 0 });
      }

      let waitNext = 0;
      interaction.channel.guild.channels.forEach((c) => {
        if (
          c.type !== 0 ||
          (c.permissionOverwrites.get(mutedRole.id) &&
            c.permissionOverwrites.get(mutedRole?.id)?.json &&
            c.permissionOverwrites.get(mutedRole?.id)?.json.sendMessages == false &&
            c.permissionOverwrites.get(mutedRole?.id)?.json.voiceSpeak == false)
        ) {
        } else {
          setTimeout(function () {
            // @ts-ignore
            c.editPermission(mutedRole.id, 0n, 377959221312n, 'role')
              .then(() => {})
              .catch((err) => {
                logger.error(err);
              });
          }, waitNext);
          waitNext = waitNext + 1000;
        }
      });

      await interaction.channel.guild
        .addMemberRole(
          target.id,
          mutedRole.id,
          `By: ${interaction.member?.user.username}#${interaction.member?.user.discriminator}, REASON: ${
            reason || 'null'
          } ENDS ON: ${moment(time).format('YYYY-MM-DD HH:mm')}`,
        )
        .then(async () => {
          if (!no_message) {
            response.push(target.username);
          }

          protection.commandLimit(result, 'mute', interaction);
          const updated = await database.actions.upsert({
            where: {
              action_member_guild: {
                action: "mute",
                member: target.id,
                guild: interaction.channel.guild.id
              },
            },
            update: {
              time: moment(time).toDate(),
              reason,
              botnumber: global.botnumber,
              by: interaction.member?.user.id,
              punishTime
            },
            create: {
              action: "mute",
              member: target.id,
              botnumber: global.botnumber,
              guild: interaction.channel.guild.id,
              by: interaction.member?.id,
              punishTime,
              reason,
              time: moment(time).toDate()
            }
          });
          logger.info(`[SQL] Updated mute ${updated}`);
        });
      return true;
    };

    const vmuteUser = async (interaction: CommandInteraction<TextChannel>, time: any, target: any, reason: string, punishTime: any, no_message?: boolean) => {
      // check here
      if (!no_message) response.push(target.username);
      protection.commandLimit(result, 'vmute', interaction);
      await database.actions.upsert({
        where: {
          action_member_guild: {
            action: "vmute",
            member: target.id,
            guild: interaction.channel.guild.id
          },
        },
        update: {
          time: moment(time).toDate(),
          reason,
          botnumber: global.botnumber,
          by: interaction.member?.user.id,
          punishTime
        },
        create: {
          action: "vmute",
          member: target.id,
          botnumber: global.botnumber,
          guild: interaction.channel.guild.id,
          by: interaction.member?.id,
          punishTime,
          reason,
          time: moment(time).toDate()
        }
      })
      target
        .edit(
          { mute: true },
          __(
            'vmute_main_description',
            interaction.member?.user.username,
            interaction.member?.user.discriminator,
            reason,
            moment(time).format('YYYY-MM-DD HH:mm'),
          ),
        )
        .catch((err: Error) => logger.error(err));
      return true;
    };
    const type = interaction.data?.options?.find(r => r.name === "text" || r.name === "voice")?.name;

    if (protection.commandCheckLimit(__, result, type === "text" ? 'mute': "vmute", interaction)) return;
    const timeArg = interactions.findArgumentInSubcommand(interaction, type, "time")
    let reason = interactions.findArgumentInSubcommand(interaction, type, "reason")

    let { punishTime, time, error } = interactions.validateTime(
      result.commands[type === 'voice' ? 'vmute' : 'mute'],
      timeArg,
    );
    if (error) return await interaction.reply?.(__('time_reasons_limit')).catch((err) => console.warn(err));

    // user has default time is dashboard
    if (!timeArg && result.commands[type === "voice" ? "vmute" : "mute"]?.defaultTimeType === "time") {
      const userIDs = new Set();
      userIDs.add(interactions.findArgumentInSubcommand(interaction, type, "user"));

      const bulk = interactions.findArgumentInSubcommand(interaction, type, 'bulk');
      if (bulk) {
        for (const word of bulk.split(' ')) {
          userIDs.add(word.substring(2, word.length - 1));
        }
      }

      // @ts-ignore
      for (const target of interaction.data?.resolved?.members?.values()) {
        // Maybe user was mentioned in reason or another arg.
        if (!userIDs.has(target.id)) continue;

        // @ts-ignore
        if (target.position >= interaction.member?.position || target.id === '157605500488384512') {
          return interaction.reply?.(__('cant_mute_user', target.username)).then((newMsg: any) => {
            AutoDelete.register(interaction, newMsg, result.commands[type === 'voice' ? 'vmute' : 'mute']);
          });
        }

        // Make sure the bot has permission to manage roles
        if (!interaction.channel.guild.me.permissions.has('manageRoles')) {
          return interactions.embedMessage(interaction, __('role_couldnt_change_description')).then((newMsg: CommandInteraction) => {
            AutoDelete.register(interaction, newMsg, result.commands[type === 'voice' ? 'vmute' : 'mute']);
          });
        }

        // Make sure the bot roles are higher than the muted role.
        if (interaction.channel.guild.me.position <= mutedRole.position) {
          return interactions.embedMessage(interaction, __('role_couldnt_change_description')).then((newMsg: CommandInteraction) => {
            AutoDelete.register(interaction, newMsg, result.commands[type === 'voice' ? 'vmute' : 'mute']);
          });
        }

        if (type === 'text') await muteUser(
          interaction,
          time,
          target,
          reason,
          punishTime
        );
        else if (type === 'voice') await vmuteUser(
          interaction,
          time,
          target,
          reason,
          punishTime
        );
      }

      if (response.length) {
        const final = __(
          type === 'text' ? 'mute_user_muted' : 'vmute_muted_from_description',
          response.join(', '),
        );

        // When a reason was selected, its acknowledged already so we just edit
        if (interaction.acknowledged) {
          return interaction.editOriginalMessage({ content: final, components: [] }).then((newinteraction) => {
            AutoDelete.register(interaction, newinteraction, result.commands[type === 'voice' ? 'vmute' : 'mute']);
          });
        }

        return interaction.reply?.({ content: final, components: [] }).then((newinteraction: any) => {
          AutoDelete.register(interaction, newinteraction, result.commands[type === 'voice' ? 'vmute' : 'mute']);
        });
      }
      return;
    }

    const userIDs = new Set();
    userIDs.add(interactions.findArgumentInSubcommand(interaction, type, "user"));

    const bulk = interactions.findArgumentInSubcommand(interaction, type, 'bulk');
    if (bulk) {
      for (const word of bulk.split(' ')) {
        userIDs.add(word.substring(2, word.length - 1));
      }
    }
    if(![...interaction.data.resolved?.members?.values() || []].length) return interaction.reply?.(__("cant_find_member")).then((newMsg: any) => {
			AutoDelete.register(interaction,newMsg,result.commands['kick']);
		});
    // @ts-ignore
    for (const target of interaction.data.resolved.members.values()) {
      // Maybe user was mentioned in reason or another arg.
      if (!userIDs.has(target.id)) continue;
      if (type === "voice" && !target.voiceState?.sessionID) {
        return interaction[interaction.acknowledged ? "editOriginalMessage" : "reply"]?.({content: __("vkick_not_voice_description"), components: []}).then((newinteraction: any) => {
          AutoDelete.register(interaction, newinteraction, result.commands['vmute']);
       })
        
      }

      // @ts-ignore
      if (target.position >= interaction.member.position || target.id === '157605500488384512') {
        return await interaction[interaction.acknowledged ? "editOriginalMessage" : "reply"]?.({content: __('cant_mute_user', target.username), components: []}).then((newMsg: any) => {
          AutoDelete.register(interaction, newMsg, result.commands[type === 'voice' ? 'vmute' : 'mute']);
        });
      }

      // Make sure the bot has permission to manage roles
      if (!interaction.channel.guild.me.permissions.has('manageRoles')) {
        await interactions.embedMessage(interaction, __('role_couldnt_change_description')).then((newMsg: CommandInteraction) => {
          AutoDelete.register(interaction, newMsg, result.commands[type === 'voice' ? 'vmute' : 'mute']);
        });
        continue;
      }

      // Make sure the bot roles are higher than the muted role.
      if (interaction.channel.guild.me.position <= mutedRole.position) {
        await interactions.embedMessage(interaction, __('role_couldnt_change_description')).then((newMsg: CommandInteraction) => {
          AutoDelete.register(interaction, newMsg, result.commands[type === 'voice' ? 'vmute' : 'mute']);
        });
        continue;
      }

          // discord select menu
    if (!timeArg && !reason && result.commands[type === "voice" ? "vmute" : "mute"]?.defaultTimeType === "select" && result.commands[type === 'voice' ? 'vmute' : 'mute']?.reasons?.length) {
      const selected = await interactions.selectableReason(
        __,
        interaction,
        result.commands[type === 'voice' ? 'vmute' : 'mute']?.reasons,
        type === 'voice' ? 'vmute' : 'mute',
        { result },
      );
      // User clicked cancel button
      if (!selected) return;

      // @ts-ignore
      reason = selected.reason;
      // @ts-ignore
      time = selected.time;
      // @ts-ignore
      punishTime = selected.punishTime;
    }
      if (type === 'text') await muteUser(interaction, time, target, reason, punishTime);
      else if (type === 'voice') await vmuteUser(interaction, time, target, reason, punishTime);
    }

    if (response.length) {
      const final = __(
        type === "text" ? "mute_user_muted" : "vmute_muted_from_description",
        response.join(", ")
      );

      if (interaction.acknowledged) {
        return interaction.editOriginalMessage({
          content: final,
          components: []
        }).then((newinteraction) => {
          AutoDelete.register(interaction, newinteraction, result.commands[type === "voice" ? "vmute" : "mute"]);
        })
      }

      return interaction.reply?.({
        content: final,
        components: []
      })
    }
  }
}