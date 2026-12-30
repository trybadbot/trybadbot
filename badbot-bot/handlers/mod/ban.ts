import checkAllow from '../../assets/command_allow';
import moment from 'moment';
import protection from '../modules/protection';
import AutoDelete from '../../assets/auto_delete';
import bot from '../../base/bot';
import interactions from '../../assets/interactions';
import { database } from '../../base/prisma';
import { CommandInteraction, TextChannel } from 'eris';
import { GuildResult } from '../../types/guild_result';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export default async function BanCommand(interaction: CommandInteraction<TextChannel>, result: GuildResult, __: any) {
  if (checkAllow(interaction, result, 'banMembers', 'ban', result.moderation.roles, 'mod') === true) {
    if (protection.commandCheckLimit(__, result, 'ban', interaction)) return;

    let reason = interactions.findArgument(interaction, 'reason');
    const timeArg = interactions.findArgument(interaction, 'time');
    let { punishTime, time, error } = interactions.validateTime(
      result.commands['ban'],
      timeArg,
    );
    if (error) return await interaction.reply?.(__('time_reasons_limit')).catch((err) => console.warn(err));



    const response: any = [];
    const userIDs = new Set();
    userIDs.add(interactions.findArgument(interaction, 'user'));

    const bulk = interactions.findArgument(interaction, 'bulk');
    if (bulk) {
      for (const word of bulk.split(' ')) {
        userIDs.add(word.substring(2, word.length - 1));
      }
    }

    const userIDsArray = Array.from(userIDs);

    let existingMemberIDs = new Set<string>();
    if (userIDsArray.length > 0) {
      const existingActions = await database.actions.findMany({
        where: {
          action: "ban",
          guild: interaction.channel.guild.id,
          member: {
              in: userIDsArray as string[]
          }
        }
      });
      existingMemberIDs = new Set(existingActions.map(action => action.member));
    }
    
    for (const target of interaction.data.resolved?.users?.values() || []) {
      // Perhaps user was @ mentioned in another arg like reason
      if (!userIDs.has(target.id)) continue;

      const member = interaction.data.resolved?.members?.get(target.id);

      // If the user provided is a member in the server, we need to do extra checks
      if (member && interaction.member?.position) {
        if (member.position >= interaction.member.position) {
          return await interaction[interaction.acknowledged ? "editOriginalMessage" : "reply"]?.({content: __('ban_cant_description', member.username), components: []}).then((newinteraction: any) => {
            AutoDelete.register(interaction, newinteraction, result.commands['ban']);
          });
        }

        if (interaction.channel.guild.me.position <= member.position) {
          return await interaction[interaction.acknowledged ? "editOriginalMessage" : "reply"]?.({content: __('ban_missing_permission_description'), components: []}).then((newinteraction: any) => {
            AutoDelete.register(interaction, newinteraction, result.commands['ban']);
          });
        }
      }

      // Checks done on all users not just members
      if (target.id === interaction.channel.guild.me.id) {
        return await interaction[interaction.acknowledged ? "editOriginalMessage" : "reply"]?.({content: __('ban_cant_description', target.username), components: []}).then((newinteraction: any) => {
          AutoDelete.register(interaction, newinteraction, result.commands['ban']);
        });
      }

      if (!interaction.channel.guild.me.permissions.has('banMembers')) {
        return await interaction[interaction.acknowledged ? "editOriginalMessage" : "reply"]?.({content: __('ban_missing_permission_description'), components: []}).then((newinteraction: any) => {
          AutoDelete.register(interaction, newinteraction, result.commands['ban']);
        });
      }

      if (!timeArg && !reason && result.commands.ban?.defaultTimeType === "select" && result.commands.ban?.reasons?.length) {
        const selected: any = await interactions.selectableReason(__, interaction, result.commands['ban']?.reasons, 'ban', { result });
        // User clicked cancel button
        if (!selected) return;
  
        reason = selected.reason;
        time = selected.time;
        punishTime = selected.punishTime;
      }
      
      let deleteHistory = 0;
      if (result.commands['ban'] && result.commands['ban'].deleteHistory)
        deleteHistory = Number(result.commands['ban'].deleteHistory);
      await bot
        .banGuildMember(
          interaction.channel.guild.id,
          target.id,
          deleteHistory,
          `By: ${interaction.member?.user.username}#${
            interaction.member?.user.discriminator
          }, REASON: ${reason || ''} ENDS ON: ${moment(time).format('YYYY-MM-DD HH:mm')}`,
        )
        .then(async () => {
          response.push(target.username);
          protection.commandLimit(result, 'ban', interaction);
          if (existingMemberIDs.has(target.id)) {
            await database.actions.update({
              where: {
                action_member_guild: {
                  action: "ban",
                  member: target.id,
                  guild: interaction.channel.guild.id
                }
              },
              data: {
                time: time?.toDate(),
                reason,
                botnumber: global.botnumber,
                by: interaction.member?.user.id,
                punishTime
              }
            });
          } else {
            await database.actions.create({
              data: {
                action: "ban",
                member: target.id,
                botnumber: global.botnumber,
                guild: interaction.channel.guild.id,
                by: interaction.member?.user.id,
                punishTime,
                time: time?.toDate(),
                reason
              }
            });
          }
      }).catch((err) => logger.error(err));
    }

    if (response.length) {
       // When a reason was selected, its acknowledged already so we just edit
        return interaction[interaction.acknowledged ? "editOriginalMessage" : "reply"]?.({ content: __('ban_from_server_description', response.join(', ')), components: [] })
          .then((newinteraction: any) => {
            AutoDelete.register(interaction, newinteraction, result.commands['ban']);
          });
      
      
    }
  }
};