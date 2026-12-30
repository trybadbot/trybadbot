const {
    ContainerBuilder,
    TextDisplayBuilder,
    SectionBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    ButtonBuilder,
    ButtonStyle,
    MessageFlags,
} = require("discord.js");

const { supportChannelId, onlineRoleId } = require("../config/config.json");

module.exports = async (client, thread) => {
    if (thread.parentId !== supportChannelId) return;

    await new Promise(resolve => setTimeout(resolve, 1000));

    try {
        const container = new ContainerBuilder()

            .addSectionComponents((section) =>
                section
                    .addTextDisplayComponents((text) =>
                        text.setContent(
                            `Hello <@${thread.ownerId}>,

The core team will review your request shortly.

**Available Staff:** <@&${onlineRoleId}>`
                        )
                    )
                    .setButtonAccessory((button) =>
                        button
                            .setCustomId("ticket-resolve")
                            .setLabel("Mark as Resolved")
                            .setStyle(ButtonStyle.Success)
                    )
            )

            .addSeparatorComponents((separator) =>
                separator
                    .setDivider(true)
                    .setSpacing(SeparatorSpacingSize.Small)
            )

            .addTextDisplayComponents((text) =>
                text.setContent(
                    "-# Remember that all bugs will need to be submitted in the Dev server. If this request is related to any paid subscription not given make sure proofs are legitimate and reviewed. All activity is monitored."
                )
            );

        await thread.send({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { users: [thread.ownerId], roles: [onlineRoleId] }
        });

    } catch (error) {
        console.error("Error sending support container:", error);
    }
};
