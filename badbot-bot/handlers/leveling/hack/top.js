const checkAllow = require('../../../assets/command_allow');
const AutoDelete = require('../../../assets/auto_delete');
const { redis } = require('../../../base/redis');
const { checkGuildPremiumStatus } = require('../../../assets/premium_check');

module.exports = async (__, msg, result) => {
  if (checkAllow(msg, result, undefined, 'top', undefined, 'leveling') !== true) return;

  const premiumStatus = await checkGuildPremiumStatus(msg.channel.guild.id);
  if (!premiumStatus.allowed) return;

  if(msg.channel.guild.memberCount > msg.channel.guild.members.size) await msg.channel.guild.fetchAllMembers();

  const [roleMention] = msg.roleMentions

  if (!msg.args[1] || ['day', 'week', 'month'].includes(msg.args[1]) || (!msg.args[2] && roleMention)) {
    let table =
      msg.args[2] || (msg.args[1] && !msg.args[1].startsWith('<'))
        ? `members_text_xp_${msg.args[1]}_${msg.channel.guild.id}`
        : `members_text_xp_${msg.channel.guild.id}`;
    // text

    const [text, voice] = await Promise.all([
      redis.zrevrange(table, 0, roleMention ? 1000 : 4, 'WITHSCORES'),
      redis.zrevrange(table.replace('text', 'voice'), 0, roleMention ? 1000 : 4, 'WITHSCORES')
    ]);

    const text_members = [];
    const text_scores = [];

    for (let i = 0; i < text.length; i++) {
      // the db is [id, score, id, score]; We only need to loop on ids
      if (i % 2 !== 0) continue;

      const userId = text[i];
      const score = text[i + 1];

      if (roleMention) {
        // This user doesn't have the necessary role, skip.
        if (
          !msg.channel.guild.members.has(userId) ||
          !msg.channel.guild.members.get(userId).roles.includes(roleMention)
        )
          continue;

        text_members.push(userId);
        text_scores.push(score);
      } else {
        text_members.push(userId);
        text_scores.push(score);
      }
    }

    let toptext_text = text_members
      .filter((_m, i) => i < 5)
      .map((m, i) =>
        m === msg.author.id
          ? `**#${i + 1} I <@!${m}> XP: \`${text_scores[i]}\`**`
          : `#${i + 1} I <@!${m}> XP: \`${text_scores[i]}\``,
      );

    if (!text_members.includes(msg.author.id)) {
      const xp = Number(await redis.zscore(table, msg.author.id) || 0);
      const rank = Number(await redis.zrevrank(table, msg.author.id) || 0);
      toptext_text.push(
        `**#${rank === 0 ? msg.channel.guild.memberCount : rank + 1} I <@!${msg.author.id}> XP: \`${xp}\`**`,
      );
    }

    // voice
    const voice_members = [];
    const voice_scores = [];

    //.requested feature to filter by role
    for (let i = 0; i < voice.length; i++) {
      // the db is [id, score, id, score]; We only need to loop on ids
      if (i % 2 !== 0) continue;

      const userId = voice[i];
      const score = voice[i + 1];

      if (roleMention) {
        // This user doesn't have the necessary role, skip.
        if (
          !msg.channel.guild.members.has(userId) ||
          !msg.channel.guild.members.get(userId).roles.includes(roleMention)
        )
          continue;

        voice_members.push(userId);
        voice_scores.push(score);
      } else {
        voice_members.push(userId);
        voice_scores.push(score);
      }
    }

    let topvoice_text = voice_members
      .filter((_m, i) => i < 5)
      .map((m, i) =>
        m === msg.author.id
          ? `**#${i + 1} I <@!${m}> XP: \`${voice_scores[i]}\`**`
          : `#${i + 1} I <@!${m}> XP: \`${voice_scores[i]}\``,
      );

    if (!voice_members.includes(msg.author.id)) {
      const [xp_raw, rank_raw] = await Promise.all([
        redis.zscore(table.replace('text', 'voice'), msg.author.id),
        redis.zrevrank(table.replace('text', 'voice'), msg.author.id),
      ]);
      const xp = Number(xp_raw || 0);
      const rank = Number(rank_raw || 0);

      topvoice_text.push(
        `**#${rank === 0 ? msg.channel.guild.memberCount : rank + 1} I <@!${msg.author.id}> XP: \`${xp}\`**`,
      );
    }

    toptext_text.push(`:sparkles: **${__('top_more')}** \`/top text ${msg.args[1] ? !msg.args[1].startsWith('<') ? `<@&${msg.args[1]}>` : `${msg.args[1]}` : ''}\``);
    topvoice_text.push(`:sparkles: **${__('top_more')}** \`/top voice ${msg.args[1] ? !msg.args[1].startsWith('<') ? `<@&${msg.args[1]}>` : `${msg.args[1]}` : ''}\``);

    return msg
      .reply({
        content: roleMention ? ` Filter : **${msg.channel.guild.roles.get(roleMention).name}**` : ``,
        embed: {
          //"title": ,
          color: 8387074,
          timestamp: new Date().toISOString(),
          footer: {
            icon_url: msg.author.avatarURL,
            text: msg.author.username ,
          },

          author: {
            name: __('top_leaderboards'),
            icon_url: msg.channel.guild.iconURL,
          },
          fields: [
            {
              name: __('top_5text'),
              value: toptext_text.join('\n'),
              inline: true,
            },
            {
              name: __('top_5voice'),
              value: topvoice_text.join('\n'),
              inline: true,
            },
          ],
        },
      })
      .then((newMsg) => {
        AutoDelete.register(msg, newMsg, result.commands['top']);
      });
  }

  let top_type = msg.args[1];
  if (!['text', 'voice', 'invites', 'inv'].includes(top_type)) return;
  if(top_type === "inv") top_type = 'invites';
  let mm = 0;
  let pagenumber = 1;
  let top_table = `members_${top_type === "invites" ? top_type : top_type + "_xp"}_`;
  if (!isNaN(msg.args[2])) {
    pagenumber = Number(Number(msg.args[2]).toFixed());
    if (pagenumber < 1) pagenumber = 1;
    mm = (pagenumber - 1) * 10;
  } else if (msg.args[2] === 'day' || msg.args[2] === 'week' || msg.args[2] === 'month') {
    top_table += `${msg.args[2]}_`;
    if (!isNaN(msg.args[3])) {
      pagenumber = Number(Number(msg.args[3]).toFixed());
      if (pagenumber < 1) pagenumber = 1;
      mm = (pagenumber - 1) * 10;
    }
  }

  let data = await redis.zrevrange(
    `${top_table}${msg.channel.guild.id}`,
    roleMention ? 0 : mm,
    roleMention ? 1000 : mm + 9,
    'WITHSCORES',
  );

  const members = [];
  const scores = [];

  //.requested feature to filter by role
  for (let i = 0; i < data.length; i++) {
    // the db is [id, score, id, score]; We only need to loop on ids
    if (i % 2 !== 0) continue;

    const userId = data[i];
    const score = data[i + 1];

    if (roleMention) {
      // This user doesn't have the necessary role, skip.
      if (!msg.channel.guild.members.has(userId) || !msg.channel.guild.members.get(userId).roles.includes(roleMention))
        continue;

      members.push(userId);
      scores.push(score);
    } else {
      members.push(userId);
      scores.push(score);
    }
  }

  let membersList = members.map((m, i) =>
    m === msg.author.id
      ? `**#${mm + i + 1} I <@!${m}> XP: \`${scores[i]}\`**`
      : `#${mm + i + 1} I <@!${m}> XP: \`${scores[i]}\``,
  );

  // my score
  if (!members.includes(msg.author.id)) {
    let xp = Number((await redis.zscore(`${top_table}${msg.channel.guild.id}`, msg.author.id)) || 0);
    let rank = Number((await redis.zrevrank(`${top_table}${msg.channel.guild.id}`, msg.author.id)) || 0);
    if (rank > mm) {
      membersList.push(
        `**#${rank === 0 ? msg.channel.guild.members.size : rank + 1} I <@!${msg.author.id}> ${top_type === "invites" ? "INVITES" : "XP"}: \`${xp}\`**`,
      );
    } else {
      membersList.unshift(
        `**#${rank === 0 ? msg.channel.guild.members.size : rank + 1} I <@!${msg.author.id}> ${top_type === "invites" ? "INVITES" : "XP"}: \`${xp}\`**`,
      );
    }
  }
  // end wrong

  let myLen = await redis.zcard(top_table + msg.channel.guild.id);
  let totalPages = Math.ceil(Number(myLen / 10));

  let top_title = top_type === 'text' ? __('top_text_score') : top_type === "voice" ? __('top_voice_score') : "TOP INVITES";
  if (roleMention) {
    top_title += ` [${msg.channel.guild.roles.get(roleMention).name}]`;
  }
  return msg
    .reply({
      embed: {
        title: `**${top_title}** [${pagenumber}/${totalPages}]`,
        description: membersList.join('\n'),
        color: 8387074,
        timestamp: new Date().toISOString(),
        footer: {
          icon_url: msg.author.avatarURL,
          text: msg.author.username ,
        },
        author: {
          name: __('top_leaderboards'),
          icon_url: msg.channel.guild.iconURL,
        },
      },
    })
    .then((newMsg) => {
      AutoDelete.register(msg, newMsg, result.commands['top']);
    });
};
