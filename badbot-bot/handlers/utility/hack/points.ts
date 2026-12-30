import checkAllow from '../../../assets/command_allow';
import AutoDelete from '../../../assets/auto_delete';
import bot from '../../../base/bot';
import getTargetMember from '../../../assets/get_target_member';
import databaseService from '../../../services/database';
import { GuildResult } from '../../../types/guild_result';
import { GuildTextableChannel, Message } from 'eris';
import Logger from '@ayanaware/logger';

const logger = Logger.get();

export default async function pointsPrefixCommand(
  msg: Message<GuildTextableChannel>,
  result: GuildResult,
  __: Function,
) {
  if (!checkAllow(msg, result, undefined, 'points', undefined, 'utility')) return;

  let target = await getTargetMember(bot, msg, true);
  let points = msg.args[2];
  if (!target && msg.args[2]) {
    target = await getTargetMember(bot, msg, true, 2);
    if (target) points = msg.args[3];
    else if (!target && msg.args[1] !== 'list') return msg.reply?.({ content: __('cant_find_member'), flags: 64 });
  }

  if (target || msg.args[1] === 'reset') {
    if (
      !(
        msg.member?.permissions.has('manageGuild') ||
        (result.commands['points'] &&
          result.commands['points'].managers &&
          result.commands['points'].managers.some((m: string) => msg.member.roles.includes(m)))
      )
    )
      return msg.reply?.({ content: __('points_only_managers'), flags: 64 }).catch((err) => console.warn(err));

    if (msg.args[1] === 'reset' && !points) {
      if (target) {
        await databaseService.points.delete(msg.channel.guild.id, target.id);
        return msg
          .reply?.({ content: __('points_new', target.username, 0) })
          .then((newMsg) => {
            AutoDelete.register(msg, newMsg, result.commands['points']);
          })
          .catch((err) => console.warn(err));
      } else {
        // Delete points for everyone in the guild
        await databaseService.points.purge({ guildId: msg.channel.guild.id });
        return msg
          .reply?.({ content: __('points_done_reset') })
          .then((newMsg) => {
            AutoDelete.register(msg, newMsg, result.commands['points']);
          })
          .catch((err) => console.warn(err));
      }
    }

    if (!points) {
      const doc = await databaseService.points.get(msg.channel.guild.id, target.id);
      return msg
        .reply?.(__('points_target_user', target.username, doc?.points ?? 0))
        .then((newMsg) => {
          AutoDelete.register(msg, newMsg, result.commands['points']);
        })
        .catch((err) => console.warn(err));
    }

    let value = parseInt(points.replace(/\D/g, ''));
    if (typeof value === 'undefined' || value == null || isNaN(value)) {
      return msg
        .reply?.({ content: __('points_valid_number'), flags: 64 })
        .then((newMsg) => {
          AutoDelete.register(msg, newMsg, result.commands['points']);
        })
        .catch((err) => console.warn(err));
    }

    let payload = { points: value };
    let increment = false;

    if (points.startsWith('+') || msg.args[1] === 'increase') {
      payload.points = +value;
      increment = true;
    } else if (points.startsWith('-') || msg.args[1] === 'decrease') {
      payload.points = -value;
      increment = true;
    }

    try {
      await databaseService.points.upsert({ guildId: msg.channel.guild.id, userId: target.id }, payload, increment);
      const doc = await databaseService.points.get(msg.channel.guild.id, target.id);
      if (doc) {
        if (doc.points === 0) await databaseService.points.delete(doc.guildId, doc.userId);
        return msg
          .reply?.({ content: __('points_new', target.username, doc.points) })
          .then((newMsg) => {
            AutoDelete.register(msg, newMsg, result.commands['points']);
          })
          .catch((err) => console.warn(err));
      }
    } catch (err) {
      logger.info(err);
    }
  } else {
    // points list
    let allPoints = await databaseService.points.findMany.execute(msg.channel.guild.id);

    let sendMsg = `use \`/help ${msg.args[0].replace(msg.prefix as string, '')}\` for more info!`;
    let title = '**No points have been recorded yet**';
    let role = msg.channel.guild.roles.get(msg.channel.guild.id);

    // filter points by role
    if (points || (msg.args[1] && msg.args[1].match(/^[0-9]+$/) == null)) {
      let roleName = msg.args
        .filter((a) => a !== 'list')
        .slice(1, msg.args.length > 2 ? msg.args.length - 1 : msg.args.length)
        .join(' ')
        .toLowerCase();
      role = msg.channel.guild.roles.find(
        (r) => r.name.toLowerCase().includes(roleName.toLowerCase()) || r.id === roleName.replace(/\D/g, ''),
      );

      if (!role) {
        return msg
          .reply?.({ content: __('setcolor_cant_find_description'), flags: 64 })
          .then((newMsg) => {
            AutoDelete.register(msg, newMsg, result.commands['points']);
          })
          .catch((err) => console.warn(err));
      }

      const roleID = role.id;
      if (roleID !== msg.channel.guild.id) {
        allPoints = allPoints.filter(
          (points) =>
            msg.channel.guild.members.has(points.userId) &&
            msg.channel.guild.members.get(points.userId)?.roles.includes(roleID),
        );
      }
    }

    if (allPoints.length > 0) {
      let page = parseInt(msg.args[msg.args.length - 1]) || 1;
      page = page > 9999 ? 1 : page;
      let lastPage = Math.ceil(allPoints.length / 10);
      title = `${__('points_title').replace(':', '')} [${page}/${lastPage}]`;
      let elements = allPoints.slice(page * 10 - 10, page * 10);
      sendMsg = `${
        role
          ? `Filtered by role: ${role.mention}\nTotal points: **${allPoints
              .filter((sh) => sh.points)
              .reduce((accumulator, currentValue) => accumulator + currentValue.points, 0)}**\n`
          : ``
      }${elements
        .map((p, index) => `${page * 10 - 10 + index + 1} I <@${p.userId}> \u200b **${p.points}**`)
        .join('\n')}`;
      if (page !== lastPage)
        sendMsg += `\n\n:sparkles: **${__('top_more')}** \`${msg.args[0]} ${role ? role.name + ' ' : ''}${page + 1}\``;
    }

    msg
      .reply?.({
        embed: {
          title,
          description: sendMsg,
          footer: {
            icon_url: msg.author.avatarURL,
            text: __('points_requested', msg.author.username),
          },
        },
      })
      .then((newMsg) => {
        AutoDelete.register(msg, newMsg, result.commands['points']);
      })
      .catch((err) => console.warn(err));
  }
}
