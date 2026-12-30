const checkAllow = require("../../assets/command_allow");
const AutoDelete = require("../../assets/auto_delete");
const { redis } = require("../../base/redis");
const bot = require('../../base/bot');
const levels = require('../utility/json_levels.json');
const getTargetMember = require('../../assets/get_target_member');
const { database } = require('../../base/prisma');
const { checkGuildPremiumStatus } = require('../../assets/premium_check');
const wait = {};

module.exports = async (msg, result, __) => {
    if (!checkAllow(msg, result, "administrator", "setlevel", undefined, 'leveling')) return;

    // Returning without a response leaves a slash interaction unacknowledged, which Discord surfaces
    // as "The application did not respond" — deny ephemerally instead.
    const premiumStatus = await checkGuildPremiumStatus(msg.channel.guild.id);
    if (!premiumStatus.allowed) return msg.interactionCommand ? msg.reply({ content: __("setxp_premium"), flags: 64 }) : undefined;

    if (!msg.args[1] || !msg.args[2] || !msg.args[3]) return require('../utility/help')(msg, result, __, 'setlevel');

    const user = await getTargetMember(bot, msg, true);
    if (!user) {
        return msg.embedMessage(__("cant_find_user", msg.author.username, msg.args[1])).then((newMsg) => {
            AutoDelete.register(msg, newMsg, result.commands['setlevel']);
        })
    }
    // ignore bots for given xp
    if (user.bot) {
        return msg.reply({
            content: __("cant_bots"),
            flags: 64
        })
    }
    if (Number(msg.args[3]) > levels.length - 1) return msg.reply({ content: __("setlevel_max_level", levels.length - 1), flags: 64 })

    const confirmMessage = await msg.reply({
        content: __("setlevel_confirm_message", user.username),
        components: [
            {
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 3,
                        label: __("confirm"),
                        custom_id: "setlevel_confirm"
                    },
                    {
                        type: 2,
                        style: 2,
                        label: __("reason_cancel"),
                        custom_id: "setlevel_cancel"
                    }
                ]
            }
        ]
    })
    wait[msg.author.id + msg.channel.id] = { msg: confirmMessage, level: Math.abs(Number(msg.args[3])), user, type: msg.args[2] };
}

module.exports.confirm = async (__, interaction, member, channel_id, data, result) => {
    if (wait[member.id + channel_id]) {
        const awaited = wait[member.id + channel_id];
        delete wait[member.id + channel_id];

        if (data.custom_id === 'setlevel_cancel') {
            awaited.msg.delete();
            return;
        }

        if (data.custom_id === 'setlevel_confirm') {
            const oldUserXp = {
                voice: Number((await redis.zscore(`members_voice_xp_${member.guild.id}`, awaited.user.id)) || 0),
                text: Number((await redis.zscore(`members_text_xp_${member.guild.id}`, awaited.user.id)) || 0)
            };
            const getLevel = (score, division = 1) => {
                let level = 0;
                for (let x = 0, len = levels.length; x < len; x++) {
                  let levelXp = levels[x] / division;
                  if (score > levelXp) {
                    level = x;
                  }
                }
                return level;
            };
            const type = awaited.type;
            const nextLevelXp = type === 'text' ? Math.floor((levels.at(awaited.level)) / 2) + 1 : Math.floor(levels.at(awaited.level)) + 1;
            redis.zadd(`members_${type}_xp_${interaction.member.guild.id}`, nextLevelXp, awaited.user.id);
        
            awaited.msg.edit({
                content: __("setlevel_changed_level", awaited.user.username),
                components: []
            }).then((newMsg) => {
                AutoDelete.register(awaited.msg, newMsg, result.commands['setlevel']);
            });

            await database.panelLogs.create({
                data: {
                  user: member.id,
                  guild: member.guild.id,
                  action: `Updated ${type} level for ${awaited.user.username} from ${
                    type === 'text' ? getLevel(oldUserXp[type], 2) : getLevel(oldUserXp[type])
                  } to ${
                    type === 'text' ? getLevel(nextLevelXp, 2) : getLevel(nextLevelXp)
                  }`,
                  time: new Date()
                }
              });
        }
    }
}