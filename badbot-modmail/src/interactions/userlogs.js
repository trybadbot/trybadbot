const Eris = require("eris");
const moment = require("moment");
const threads = require("../data/threads");
const utils = require("../utils/utils");
const config = require("../config");

// Store pagination data
const paginationData = new Map();

/**
 * Check if member has allowed role
 */
function hasAllowedRole(member) {
  const allowedRoles = config.userlogsAllowedRoleIDs || [];
  return member.roles.some(r => allowedRoles.includes(r)) || utils.isDev(member);
}

/**
 * Build embed for a specific page
 */
async function buildLogsEmbed(userThreads, userId, page, perPage = 5) {
  const totalPages = Math.ceil(userThreads.length / perPage);
  const startIndex = page * perPage;
  const endIndex = Math.min(startIndex + perPage, userThreads.length);
  
  const embed = {
    color: 0x5865F2,
    author: {
      name: "User Logs",
      icon_url: "https://probot.io/static/media/probot_logo.png"
    },
    title: `📋 Logs for User`,
    description: `<@${userId}> (${userId})\n\n**Total Threads:** ${userThreads.length}`,
    fields: [],
    footer: {
      text: `Page ${page + 1} of ${totalPages} • BadBot Modmail System`
    },
    timestamp: new Date()
  };

  for (let i = startIndex; i < endIndex; i++) {
    const t = userThreads[i];
    const logUrl = await t.getLogUrl();
    const createdAt = moment.utc(t.created_at).format("YYYY-MM-DD HH:mm");
    const closedBy = t.scheduled_close_name || "Unknown";
    const topic = t.topic || "No topic";
    
    embed.fields.push({
      name: `#${i + 1} - ${createdAt}`,
      value: `**Closed by:** ${closedBy}\n**Topic:** ${topic}\n**Log:** [View Log](${logUrl})`,
      inline: true
    });
  }

  return embed;
}

/**
 * Build pagination buttons
 */
function buildPaginationButtons(page, totalPages, uniqueId) {
  const buttons = [];
  
  // Previous button
  buttons.push({
    type: 2,
    style: 2,
    label: "Previous",
    emoji: { name: "⏮️" },
    custom_id: `userlogs:prev_${uniqueId}`,
    disabled: page === 0
  });
  
  // Next button
  buttons.push({
    type: 2,
    style: 2,
    label: "Next",
    emoji: { name: "⏭️" },
    custom_id: `userlogs:next_${uniqueId}`,
    disabled: page >= totalPages - 1
  });

  return [{
    type: 1,
    components: buttons
  }];
}

const interaction = {
  name: "userlogs",
  type: Eris.Constants.InteractionTypes.MESSAGE_COMPONENT,
  
  handler: async (interaction, customID) => {
    // customID format: "prev_uniqueId" or "next_uniqueId" (after main.js splits on ":")
    const parts = customID.split("_");
    const action = parts[0]; // "prev" or "next"
    const uniqueId = parts.slice(1).join("_"); // Rest of the string (uniqueId contains _)
    
    const data = paginationData.get(uniqueId);

    if (!data) {
      await interaction.deferUpdate();
      return interaction.editParent({
        content: "❌ This session has expired. Please run the command again.",
        embeds: [],
        components: []
      });
    }

    // Check if session expired
    if (Date.now() > data.expires) {
      paginationData.delete(uniqueId);
      await interaction.deferUpdate();
      return interaction.editParent({
        content: "❌ This session has expired. Please run the command again.",
        embeds: [],
        components: []
      });
    }

    // Defer update first
    await interaction.deferUpdate();

    // Update page
    if (action === "next") {
      data.page++;
    } else if (action === "prev") {
      data.page--;
    }

    const totalPages = Math.ceil(data.userThreads.length / data.perPage);
    
    // Ensure page is within bounds
    data.page = Math.max(0, Math.min(data.page, totalPages - 1));

    const embed = await buildLogsEmbed(data.userThreads, data.userId, data.page, data.perPage);
    const components = buildPaginationButtons(data.page, totalPages, uniqueId);

    await interaction.editParent({
      embeds: [embed],
      components: components
    });
  }
};

// Export interaction and functions for use in userlogs module
module.exports = interaction;
module.exports.paginationData = paginationData;
module.exports.buildLogsEmbed = buildLogsEmbed;
module.exports.buildPaginationButtons = buildPaginationButtons;
module.exports.hasAllowedRole = hasAllowedRole;

