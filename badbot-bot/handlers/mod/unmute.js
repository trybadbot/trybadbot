const checkAllow = require('../../assets/command_allow');
const AutoDelete = require('../../assets/auto_delete');
const interactions = require('../../assets/interactions');
const getTargetMember = require('../../assets/get_target_member');
const { database } = require('../../base/prisma');

module.exports = async (interaction, result, __) => {
    if (!checkAllow(interaction, result, "manageRoles", "unmute", result.moderation.roles, "mod")) return;
    const type = interaction.data.options.find(r => r.name === "text" || r.name === "voice")?.name;
    const [target] = interaction.data?.resolved?.members?.values() ?? [];
    if (!target) {
        return interaction.reply({
            content: __("cant_find_member"),
            flags: 64
        })
    }

    const mutedRole = interaction.channel.guild.roles.find(r => r.name === "Muted");
    if (!mutedRole) {
        return interactions.embedMessage(interaction, __("unmute_cant_find_description")).then((newInteraction) => {
            AutoDelete.register(interaction, newInteraction, result.commands['unmute']);
        })
    }

    if (
        interaction.channel.guild.me.position <= mutedRole.position ||
        !interaction.channel.guild.me.permissions.has('manageRoles')
    ) {
        return interaction.reply({
            content: __("unmute_check_permissions_description"),
            flags: 64
        })
    }

    if (type === "voice") {
        if (target.voiceState && target.voiceState.mute) {
            await target.edit({ mute: false });
            return interaction.reply(__("unvmute_member_voice_description", target.user.username))
            .then((newInteraction) => {
                AutoDelete.register(interaction, newInteraction, result.commands["unmute"]);
            })
        } else {

            let updated = await database.actions.update({
                where: {
                    action_member_guild: {
                        action: "vmute",
                        member: target.id,
                        guild: interaction.channel.guild.id
                    }
                },
                data: {
                    time: new Date(),
                }
            })
            if (updated) {
                return interaction.reply({
                    content: __("unvmute_member_voice_description", target.user.username)
                }).then((newInteraction) => {
                    AutoDelete.register(interaction, newInteraction, result.commands["unmute"]);
                })
            }
            return interaction.reply({
                content: __("unvmute_not_muted_description", target.user.username),
                flags: 64
            })
        }
    } else if (type === "text") {
        if (target.roles && target.roles.includes(mutedRole.id)) {
            await target.removeRole(mutedRole.id);
            return interaction.reply({
                content: __("unvmute_member_voice_description", target.user.username)
            }).then((newInteraction) => {
                AutoDelete.register(interaction, newInteraction, result.commands["unmute"])
            })
        } else {
            return interaction.reply({
                content: __("unvmute_not_muted_description", target.user.username),
                flags: 64
            }).then((newInteraction) => {
                AutoDelete.register(interaction, newInteraction, result.commands["unmute"]);
            })
        }
    }
}