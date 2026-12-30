import checkAllow from '../../assets/command_allow';
import AutoDelete from '../../assets/auto_delete';
import interactions from '../../assets/interactions';
import { GuildResult } from '../../types/guild_result';
import { CommandInteraction, GuildTextableWithThread } from 'eris';
import databaseService from '../../services/database';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export default async function pointsCommand(
  interaction: CommandInteraction<GuildTextableWithThread>,
  result: GuildResult,
  __: Function,
) {
  if (!checkAllow(interaction, result, undefined, 'points', undefined, 'utility')) return;

  const pointsType = interaction.data.options?.find((r) =>
    ['list', 'increase', 'decrease', 'reset', 'set'].includes(r.name),
  )?.name;

  // check points managers allow
  if (['increase', 'decrease', 'set', 'reset'].includes(pointsType!)) {
    if (
      !(
        interaction.member?.permissions.has('manageGuild') ||
        (result.commands['points'] &&
          result.commands['points'].managers &&
          result.commands['points'].managers.some((m: string) => interaction.member?.roles.includes(m)))
      )
    ) {
      return interaction.reply?.({
        content: __('points_only_managers'),
        flags: 64,
      });
    }
  }

  const payload = { points: 0 };
  let increment = false;

  if (['increase', 'decrease', 'set'].includes(pointsType!)) {
    const [target] = [...(interaction.data.resolved?.members?.values() ?? [])];
    if (!target) {
      return interaction.reply?.({
        content: __("cant_find_member"),
        flags: 64
      })
    }
    const points = interactions.findArgumentInSubcommand(interaction, pointsType, 'points');
    if (pointsType === 'increase') {
      payload.points = +points;
      increment = true;
    } else if (pointsType === 'decrease') {
      payload.points = -points;
      increment = true;
    } else if (pointsType === 'set') {
      payload.points = points;
    }
    logger.info({increment})
    try {
      await databaseService.points.upsert(
        { guildId: interaction.channel.guild.id, userId: target.id },
        payload,
        increment,
      );

      const doc = await databaseService.points.get(interaction.channel.guild.id, target.id);
      if (doc) {
        if (doc.points === 0) await databaseService.points.delete(interaction.channel.guild.id, target.id);

        return interaction
          .reply?.({
            content: __('points_new', target.username, doc.points),
          })
          .then((newInteraction) => {
            AutoDelete.register(interaction, newInteraction!, result.commands['points']);
          });
      }
    } catch (err) {
      logger.error(err);
    }
  } else if (pointsType === 'list') {
    let allPoints = await databaseService.points.findMany.execute(interaction.channel.guild.id);
    let sendMsg = `use \`/help points\` for more info!`;
    let title = '**No points have been recorded yet**';
    let [role] = interaction.data.resolved?.roles?.values() ?? [];

    if (role && role.id !== interaction.channel.guild.id) {
      allPoints = allPoints.filter((pointsObj) =>
        interaction.channel.guild.members.get(pointsObj.userId)?.roles.includes(role.id),
      );
    }

    if (allPoints.length > 0) {
      let page = interactions.findArgumentInSubcommand(interaction, pointsType, 'page') || 1;
      page = page > 9999 ? 1 : page;
      let lastPage = Math.ceil(allPoints.length / 10);
      title = `${__('points_title').replace(':', '')} [${page}/${lastPage}]`;
      let elements = allPoints.slice(page * 10 - 10, page * 10);
      sendMsg = `${
        role
          ? `Filters by role: ${role.mention}\nTotal points: **${allPoints
              .filter((sh) => sh.points)
              .reduce((acc, currentValue) => acc + currentValue.points, 0)}**\n`
          : ''
      }${elements
        .map((p, index) => `${page * 10 - 10 + index + 1} I <@${p.userId}> \u200b **${p.points}**`)
        .join('\n')}`;
      if (page !== lastPage)
        sendMsg += `\n\n:sparkles: **${__('top_more')}** \`/points list ${role ? role.name : ''} ${parseInt(page + 1)}\``;
    }

    interaction
      .reply?.({
        embeds: [
          {
            title,
            description: sendMsg,
            footer: {
              text: __('points_requested', interaction.member?.user.username),
              icon_url: interaction.member?.avatarURL,
            },
          },
        ],
      })
      .then((newInteraction) => {
        AutoDelete.register(interaction, newInteraction!, result.commands['points']);
      });
  } else if (pointsType === 'reset') {
    const [target] = interaction.data.resolved?.members?.values() ?? [];
    if (target && (interaction.data.options?.[0] as any).options?.find((op: any) => op.name === "user")) {
      await databaseService.points.delete(interaction.channel.guild.id, target.id);
      return interaction
        .reply?.({
          content: __('points_new', target.username, 0),
        })
        .then((newInteraction) => {
          AutoDelete.register(interaction, newInteraction!, result.commands['points']);
        });
    } else {
      await databaseService.points.purge({guildId: interaction.channel.guild.id});
      return interaction
        .reply?.({
          content: __('points_done_reset'),
        })
        .then((newInteraction) => {
          AutoDelete.register(interaction, newInteraction!, result.commands['points']);
        });
    }
  }
}
