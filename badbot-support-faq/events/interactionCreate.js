const { publishers } = require("../config/status.json");

module.exports = async (client, interaction) => {
    ////////////////////////////////
    const parts = interaction.customId.split("_");
    const buttonId = parts[0];

    // Special handling for staff-list: buttonId_action_page_userId
    if (buttonId === "staff-list") {
        const data = parts.slice(1); // ["prev", "0", "123456"]
        const path = require("../components/staff-list.js");
        return await path[buttonId]({ interaction, client, data });
    }

    // Regular parsing for other components
    const [, memberId, ...data] = parts;

    // Check memberId for components that use it (skip for promote components)
    const skipMemberCheck = ["promote-roles", "promote-lang", "promote-cancel", "ticket-resolve"];
    if (!skipMemberCheck.includes(buttonId) && memberId != "all" && interaction.user.id !== memberId) {
        return;
    }
    ////////////////////////////////
    let path = null;

    if (interaction.isButton()) {
        if (buttonId === "promote-lang" || buttonId === "promote-cancel") {
            path = require("../components/promote.js");
        } else if (buttonId === "support-menu") {
            path = require("../components/button.js");
        } else if (buttonId.startsWith("status-")) {
            if (!publishers.includes(interaction.user.id))
                return interaction.reply({
                    content: "You are not authorized to use this button.", ephemeral: true
                });
            path = require("../components/status_button.js");
        } else if (buttonId === "ticket-resolve") {
            path = require("../components/ticket-resolve.js");
        }
    }
    else if (interaction.isModalSubmit()) {
        path = require("../components/modal.js");
    }
    else if (interaction.isStringSelectMenu()) {
        if (buttonId === "promote-roles") {
            path = require("../components/promote-roles.js");
        } else if (buttonId === "promote-lang") {
            path = require("../components/promote.js");
        } else {
            path = require("../components/menu.js");
        }
    }
    ////////////////////////////////
    if (path) await path[buttonId]({ interaction, client, data });
    ////////////////////////////////
};
