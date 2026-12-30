const { EmbedBuilder } = require("discord.js");
const { staffRoles, resolvedTagId } = require("../config/config.json");

module.exports = {
    "ticket-resolve": async ({ interaction, client }) => {
        try {
            // Permission check: Executive director, Operations Lead, Overseer
            const hasPermission = interaction.member.roles.cache.has(staffRoles["Executive director"]) ||
                interaction.member.roles.cache.has(staffRoles["Operations Lead"]) ||
                interaction.member.roles.cache.has(staffRoles["Overseer"]);

            if (!hasPermission) {
                return interaction.reply({
                    content: "❌ Only Overseers and above can resolve tickets.",
                    ephemeral: true
                });
            }

            const thread = interaction.channel;
            if (!thread.isThread()) {
                return interaction.reply({
                    content: "❌ This command can only be used in a thread.",
                    ephemeral: true
                });
            }

            await interaction.deferUpdate();

            // Apply Resolved Tag
            // We need to keep existing tags and add the resolved one
            const currentTags = thread.appliedTags;
            if (resolvedTagId && !currentTags.includes(resolvedTagId)) {
                await thread.setAppliedTags([...currentTags, resolvedTagId]);
            }

            // Send confirmation embed
            const embed = new EmbedBuilder()
                .setColor("Green")
                .setTitle("Ticket Resolved")
                .setDescription(`This ticket has been marked as resolved by ${interaction.user}.`)
                .setTimestamp();

            await thread.send({ embeds: [embed] });

            // Lock and Archive
            // Locking first prevents further messages
            await thread.setLocked(true);
            await thread.setArchived(true);

        } catch (error) {
            console.error("Error resolving ticket:", error);
            await interaction.followUp({
                content: "❌ An error occurred while resolving the ticket.",
                ephemeral: true
            }).catch(() => { });
        }
    }
};
