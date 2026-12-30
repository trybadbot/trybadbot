const Staff = require("../schemas/Staff");
const { staffRoles, languageRoles, languageNames: LANG_NAMES } = require("../config/config.json");

module.exports = {
    // Language selection handler (now accepts multiple values from select menu)
    "promote-lang": async ({ client, interaction }) => {
        const parts = interaction.customId.split('_');
        // interaction.customId format: promote-lang_targetUserId_requesterId_role1,role2...
        // Note: previous format was promote-lang_langCode_targetUserId... but we changed it
        const targetUserId = parts[1];
        const requesterId = parts[2];

        // Verify requester
        if (interaction.user.id !== requesterId) {
            return interaction.reply({ content: "❌ Only the command initiator can use this menu.", ephemeral: true });
        }

        try {
            const member = await interaction.guild.members.fetch(targetUserId).catch(() => null);
            if (!member) {
                return interaction.reply({ content: "❌ User not found in this server.", ephemeral: true });
            }

            // Retrieve roles from session
            const sessionKey = `${requesterId}_${targetUserId}`;
            const sessionData = client.promoteSessions.get(sessionKey);

            if (!sessionData) {
                return interaction.reply({ content: "❌ Session expired or invalid. Please run the command again.", ephemeral: true });
            }

            const roleSelection = sessionData.roles;
            const adminAccess = roleSelection.includes("ADMIN_ACCESS");
            const roleIds = roleSelection.filter(v => v !== "ADMIN_ACCESS" && v !== "");

            // Get selected languages from interaction.values (Array)
            const selectedLanguages = interaction.values;

            // Assign language roles
            let warnings = [];
            for (const langCode of selectedLanguages) {
                const languageRoleId = languageRoles[langCode];
                if (languageRoleId && !member.roles.cache.has(languageRoleId)) {
                    try {
                        await member.roles.add(languageRoleId);
                    } catch (e) {
                        warnings.push(`Could not add ${LANG_NAMES[langCode]} role (Missing Permissions)`);
                    }
                }
            }

            // Update or create staff record
            const existingStaff = await Staff.findOne({ userId: targetUserId });

            const updateData = {
                userId: targetUserId,
                roles: roleIds,
                adminAccess: adminAccess,
                language: selectedLanguages, // Store array
                updatedBy: requesterId
            };

            // Only set addedAt if creating a new record
            if (!existingStaff) {
                updateData.addedAt = new Date();
            }

            await Staff.findOneAndUpdate(
                { userId: targetUserId },
                updateData,
                { upsert: true, new: true }
            );

            // Clean up session
            client.promoteSessions.delete(sessionKey);

            // Assign Discord staff roles
            const rolesToAdd = roleIds.filter(roleId => !member.roles.cache.has(roleId));
            if (rolesToAdd.length > 0) {
                try {
                    await member.roles.add(rolesToAdd);
                } catch (e) {
                    warnings.push("Could not assign some Staff roles (Missing Permissions)");
                }
            }

            // Build response
            const getRoleName = (roleId) => {
                for (const [name, id] of Object.entries(staffRoles)) {
                    if (id === roleId) return name;
                }
                return roleId;
            };

            const roleNames = roleIds.map(getRoleName).join(", ") || "None";
            const langNames = selectedLanguages.map(l => LANG_NAMES[l]).join("\n");

            const { EmbedBuilder } = require("discord.js");
            const embed = new EmbedBuilder()
                .setColor("Green")
                .setTitle("✅ Staff Member Promoted")
                .setDescription(`**${member.displayName}** has been updated in the staff database.`)
                .addFields(
                    { name: "Languages", value: langNames || "None", inline: true },
                    { name: "Assigned Roles", value: roleNames, inline: false },
                    { name: "Promoted By", value: interaction.user.tag, inline: true }
                )
                .setTimestamp();

            if (adminAccess) {
                embed.setFooter({ text: "This user now has Admin Commands access" });
            }

            if (warnings.length > 0) {
                const currentFooter = embed.data.footer ? embed.data.footer.text + " | " : "";
                embed.setFooter({ text: currentFooter + "⚠️ Warning: " + warnings.join(", ") });
            }

            await interaction.update({ embeds: [embed], components: [] });

            // Send notification to configured user
            try {
                const { staffNotificationUserId } = require("../config/config.json");
                if (staffNotificationUserId) {
                    const notificationUser = await client.users.fetch(staffNotificationUserId).catch(() => null);
                    if (notificationUser) {
                        const notificationEmbed = new EmbedBuilder()
                            .setColor("Green")
                            .setTitle("🎖️ Staff Member Promoted")
                            .setDescription(`**${member.displayName}** (${targetUserId}) has been promoted.`)
                            .addFields(
                                { name: "Languages", value: langNames || "None", inline: true },
                                { name: "Assigned Roles", value: roleNames, inline: false },
                                { name: "Promoted By", value: interaction.user.tag, inline: true }
                            )
                            .setTimestamp();

                        if (adminAccess) {
                            notificationEmbed.setFooter({ text: "This user now has Admin Commands access" });
                        }

                        await notificationUser.send({ embeds: [notificationEmbed] }).catch(() => {
                            console.log(`[promote] Could not send DM to notification user ${staffNotificationUserId}`);
                        });
                    }
                }
            } catch (error) {
                console.error("[promote] Error sending notification:", error);
            }
        } catch (error) {
            console.error("Promote Language Selection Error:", error);
            await interaction.reply({ content: "❌ An error occurred while promoting the user.", ephemeral: true }).catch(() => { });
        }
    },

    // Cancel button handler
    "promote-cancel": async ({ client, interaction }) => {
        const parts = interaction.customId.split('_');
        const requesterId = parts[2];

        if (interaction.user.id !== requesterId) {
            return interaction.reply({ content: "❌ Only the command initiator can use this button.", ephemeral: true });
        }

        await interaction.update({
            content: "❌ Promotion cancelled.",
            embeds: [],
            components: []
        });
    }
};
