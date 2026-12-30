const Staff = require("../schemas/Staff");
const { languageNames: LANG_NAMES } = require("../config/config.json");

module.exports = {
    // After role selection, show language selection
    "promote-roles": async ({ client, interaction }) => {
        const parts = interaction.customId.split('_');
        const targetUserId = parts[1];
        const requesterId = parts[2];

        // Verify requester
        if (interaction.user.id !== requesterId) {
            return interaction.reply({ content: "❌ Only the command initiator can use this menu.", ephemeral: true });
        }

        const selectedRolesAndAccess = interaction.values; // Roles + potential ADMIN_ACCESS

        const member = await interaction.guild.members.fetch(targetUserId).catch(() => null);
        if (!member) {
            return interaction.reply({ content: "❌ User not found in this server.", ephemeral: true });
        }

        // Show language selection
        const { EmbedBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
        const embed = new EmbedBuilder()
            .setColor("Blue")
            .setTitle("🌐 Select Languages")
            .setDescription(`Now select the language(s) for **${member.displayName}**\n\nYou can select multiple languages.`)
            .setFooter({ text: `Requested by ${interaction.user.tag}` })
            .setTimestamp();

        // Build language options dynamically from config
        const languageOptions = Object.entries(LANG_NAMES).map(([code, fullName]) => {
            const parts = fullName.split(' ');
            const emoji = parts.pop(); // Last part is emoji
            const name = parts.join(' '); // Rest is name

            return new StringSelectMenuOptionBuilder()
                .setLabel(name)
                .setValue(code)
                .setEmoji(emoji);
        });

        // Store selected roles in session
        const sessionKey = `${requesterId}_${targetUserId}`;
        client.promoteSessions.set(sessionKey, {
            roles: selectedRolesAndAccess,
            targetId: targetUserId,
            requesterId: requesterId,
            timestamp: Date.now()
        });

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`promote-lang_${targetUserId}_${requesterId}`)
            .setPlaceholder("Select languages...")
            .setMinValues(1)
            .setMaxValues(languageOptions.length)
            .addOptions(languageOptions);

        const row1 = new ActionRowBuilder().addComponents(selectMenu);

        const cancelButton = new ButtonBuilder()
            .setCustomId(`promote-cancel_${targetUserId}_${requesterId}`)
            .setLabel("Cancel")
            .setStyle(ButtonStyle.Danger)
            .setEmoji("❌");

        const row2 = new ActionRowBuilder().addComponents(cancelButton);

        await interaction.update({ embeds: [embed], components: [row1, row2] });
    }
};
