const checkAllow = require("../../assets/command_allow");
const AutoDelete = require("../../assets/auto_delete");
const { redis } = require("../../base/redis");
const bot = require('../../base/bot');
const levels = require('../utility/json_levels.json');
const getTargetMember = require('../../assets/get_target_member');
const { checkGuildPremiumStatus } = require('../../assets/premium_check');
const { database } = require('../../base/prisma');
const wait = {};

module.exports = async (msg, result, __) => {
    if (!checkAllow(msg, result, "administrator", "setxp", undefined, 'leveling')) return;

    // Returning without a response leaves a slash interaction unacknowledged, which Discord surfaces
    // as "The application did not respond" — deny ephemerally instead.
    const premiumStatus = await checkGuildPremiumStatus(msg.channel.guild.id);
    if (!premiumStatus.allowed) return msg.interactionCommand ? msg.reply({ content: __("setxp_premium"), flags: 64 }) : undefined;

    if (!msg.args[1] || !msg.args[2] || !msg.args[3]) return require('../utility/help')(msg, result, __, 'setxp');

    const user = await getTargetMember(bot, msg, true);
    if (!user) {
        return msg.embedMessage(__("cant_find_user", msg.author.username, msg.args[1])).then((newMsg) => {
            AutoDelete.register(msg, newMsg, result.commands['setxp']);
        })
    }
    // ignore bots for given xp
    if (user.bot) {
        return msg.reply({
            content: __("cant_bots"),
            flags: 64
        })
    }

    const confirmMessage = await msg.reply({
        content: __("setxp_confirm_message", user.username),
        components: [
            {
                type: 1,
                components: [
                    {
                        type: 2,
                        style: 3,
                        label: __("confirm"),
                        custom_id: "setxp_confirm"
                    },
                    {
                        type: 2,
                        style: 2,
                        label: __("reason_cancel"),
                        custom_id: "setxp_cancel"
                    }
                ]
            }
        ]
    })
    wait[msg.author.id + msg.channel.id] = { msg: confirmMessage, xp: Math.abs(Number(msg.args[3])), user, type: msg.args[2] };
}

module.exports.confirm = async (__, interaction, member, channel_id, data, result) => {
    if (wait[member.id + channel_id]) {
        const awaited = wait[member.id + channel_id];
        delete wait[member.id + channel_id];

        if (data.custom_id === 'setxp_cancel') {
            awaited.msg.delete();
            return;
        }

        if (data.custom_id === 'setxp_confirm') {
            const currentUser = {
                voice: Number((await redis.zscore(`members_voice_xp_${member.guild.id}`, awaited.user.id)) || 0),
                text: Number((await redis.zscore(`members_text_xp_${member.guild.id}`, awaited.user.id)) || 0)
            }
            let addXp = 0;
            const type = awaited.type;
            addXp = Number(awaited.xp);
            if (addXp > Number(levels.at(-1))) addXp = Number(levels.at(-1));
            redis.zadd(`members_${type}_xp_${interaction.member.guild.id}`, addXp, awaited.user.id);
        
            awaited.msg.edit({
                content: __("setxp_changed_xp", awaited.user.username),
                components: []
            }).then((newMsg) => {
                AutoDelete.register(awaited.msg, newMsg, result.commands['setxp']);
            });

            await database.panelLogs.create({
                data: {
                  user: member.id,
                  guild: member.guild.id,
                  action: `Updated ${type} XP for ${awaited.user.username} from ${currentUser[type]} to ${addXp}`,
                  time: new Date()
                }
              });
        }
    }
}