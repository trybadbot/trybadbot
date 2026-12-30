const Staff = require("../../schemas/Staff")

module.exports = {
    name: "demote",
    async execute({ client, message, args, Discord }) {
        const { staffRoles } = require("../../config/config.json");

        // Permission Check
        if (!message.guild) {
            return message.reply("❌ This command can only be used in a server.");
        }

        // Ensure member is cached
        await message.guild.members.fetch(message.author.id).catch(() => null);

        if (!message.member) {
            return message.reply("❌ Could not fetch your member information. Please try again.");
        }

        const canManageAll = Boolean(message.member?.roles?.cache?.has(staffRoles["Executive director"]));
        const canManageBasic = Boolean(message.member?.roles?.cache?.has(staffRoles["Operations Lead"])) ||
            Boolean(message.member?.roles?.cache?.has(staffRoles["Overseer"]));

        if (!canManageAll && !canManageBasic) {
            return message.reply("❌ You don't have permission to use this command.");
        }

        // Get target user (mention or ID)
        let targetUser = message.mentions.users.first();
        if (!targetUser && args[0]) {
            targetUser = await client.users.fetch(args[0]).catch(() => null);
        }

        if (!targetUser) {
            return message.reply("❌ Please mention a user or provide a user ID. Example: `$demote @user` or `$demote 123456789`");
        }

        try {
            const staffMember = await Staff.findOne({ userId: targetUser.id });

            if (!staffMember) {
                return message.reply("❌ This user is not in the staff database.");
            }

            // Remove from database
            await Staff.deleteOne({ userId: targetUser.id });

            // Remove Discord roles
            const member = await message.guild.members.fetch(targetUser.id).catch(() => null);
            if (member) {
                const rolesToRemove = staffMember.roles.filter(roleId => member.roles.cache.has(roleId));
                if (rolesToRemove.length > 0) {
                    await member.roles.remove(rolesToRemove).catch(() => { });
                }
            }

            const embed = new Discord.EmbedBuilder()
                .setColor("Red")
                .setTitle("📉 Staff Member Demoted")
                .setDescription(`**${targetUser.globalName || targetUser.username}** has been removed from the staff database.`)
                .addFields(
                    { name: "Removed By", value: message.author.tag, inline: true },
                    { name: "Roles Removed", value: staffMember.roles.length.toString(), inline: true }
                )
                .setTimestamp();

            await message.reply({ embeds: [embed] });

            // Send notification to configured user
            try {
                const { staffNotificationUserId } = require("../../config/config.json");
                if (staffNotificationUserId) {
                    const notificationUser = await client.users.fetch(staffNotificationUserId).catch(() => null);
                    if (notificationUser) {
                        const notificationEmbed = new Discord.EmbedBuilder()
                            .setColor("Red")
                            .setTitle("📉 Staff Member Demoted")
                            .setDescription(`**${targetUser.globalName || targetUser.username}** (${targetUser.id}) has been demoted.`)
                            .addFields(
                                { name: "Removed By", value: message.author.tag, inline: true },
                                { name: "Roles Removed", value: staffMember.roles.length.toString(), inline: true }
                            )
                            .setTimestamp();

                        await notificationUser.send({ embeds: [notificationEmbed] }).catch(() => {
                            console.log(`[demote] Could not send DM to notification user ${staffNotificationUserId}`);
                        });
                    }
                }
            } catch (error) {
                console.error("[demote] Error sending notification:", error);
            }
        } catch (error) {
            console.error("Demote Error:", error);
            await message.reply("❌ An error occurred while demoting the user.");
        }
    }
};
