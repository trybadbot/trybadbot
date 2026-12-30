const Eris = require("eris");
const threads = require("../data/threads");
const config = require("../config");
const Knex = require("knex");
const knex = Knex(config.knex);
const componentsV2 = require("../utils/componentsV2");
const utils = require("../utils/utils");
const fs = require("fs");

module.exports = {
  name: "feedback",
  type: Eris.Constants.InteractionTypes.MESSAGE_COMPONENT,
  handler: async (interaction, customID) => {
    // customID expected format: "<threadId>_<rating>"
    // e.g., "thread-uuid_5"
    try {
      // Acknowledge immediately
      try { await interaction.acknowledge(); } catch (e) {}

      const bot = (interaction && interaction._client) ? interaction._client : require("../bot");

      if (!customID || !customID.includes("_")) {
        return;
      }
      // Expecting "feedback:<threadId>_<rating>"
      let threadId, rating;
      if (customID.startsWith("feedback:")) {
        const rest = customID.slice("feedback:".length);
        const parts = rest.split("_");
        threadId = parts[0];
        rating = parseInt(parts[1], 10) || 0;
      } else {
        const parts = customID.split("_");
        threadId = parts[0];
        rating = parseInt(parts[1], 10) || 0;
      }

      const thread = await threads.findById(threadId);
      if (!thread) return;

      // Ensure feedback_sent flag was set (Thread.close should have set it). If not, set it now to avoid duplicates.
      try {
        const row = await knex("threads").where("id", threadId).first();
        if (!row || !row.feedback_sent) {
          await knex("threads").where("id", threadId).update({ feedback_sent: true });
        }
      } catch (e) {
        console.error("[feedback] Failed to update feedback_sent flag:", e);
      }

      // Collect staff participants from thread_messages
      const staffMessages = await knex("thread_messages")
        .where("thread_id", threadId)
        .whereNotNull("user_id")
        .select("user_id");

      const staffIds = Array.from(new Set(staffMessages.map(m => m.user_id).filter(Boolean)));
      const staffMentions = staffIds.length ? staffIds.map(id => `<@${id}>`).join("\n") : "None";

      const userId = thread.user_id;
      const threadChannelName = thread.channel_id || thread.id;

      // Send feedback log to configured feedbackLogChannelId
      if (!config.feedbackLogChannelId) {
        console.warn("[feedback] feedbackLogChannelId not configured; skipping feedback log.");
        return;
      }

      const logPayload = {
        components: [
          {
            type: 17,
            components: [
              { type: 10, content: "⭐ **New Support Rating**" },
              { type: 14 },
              { type: 10, content: `**User:** <@${userId}>` },
              { type: 10, content: `**Rating:** ${"⭐".repeat(Math.max(0, Math.min(5, rating)))}` },
              { type: 14 },
              { type: 10, content: `**Staff involved:**\n${staffMentions}` },
              { type: 14 },
              { type: 10, content: `**Ticket:** ${threadChannelName}` },
              { type: 14 },
              { type: 10, content: `Transcript attached below.` }
            ]
          }
        ]
      };

      try {
        const feedbackChannelId = config.feedbackLogChannelId;
        if (!feedbackChannelId) {
          console.warn("[feedback] feedbackLogChannelId not configured; skipping feedback log.");
          return;
        }

        // If transcript file exists, upload it as a real file attachment first (Eris file upload)
        try {
          const logFilePath = thread.getLogFilePath && typeof thread.getLogFilePath === "function" ? thread.getLogFilePath() : null;
          if (logFilePath && fs.existsSync(logFilePath)) {
            const fileName = thread && thread.friendly_id ? `thread-${thread.friendly_id}.html` : `${thread.id}.html`;
            const fileBuffer = fs.readFileSync(logFilePath);
            await bot.createMessage(feedbackChannelId, {
              content: `📄 Transcript for Thread ${thread.friendly_id ? `#${thread.friendly_id}` : thread.id}`
            }, { file: fileBuffer, name: fileName });
          }
        } catch (e) {
          console.error("[feedback] Failed to attach transcript file to feedback log:", e);
        }

        // Send the Components V2 feedback panel (separate message) to the configured feedback channel
        await componentsV2.sendComponentsV2Message(feedbackChannelId, logPayload);
      } catch (err) {
        console.error("[feedback] Failed to send feedback log:", err);
      }
      // Disable buttons and edit the original message to show confirmation in appropriate language
      try {
        const lang = thread._userLang || "en";
        const isArabic = lang === "ar";
        const confirmation = isArabic
          ? "⭐ شكراً لتقييمك!\nملاحظاتك تساعدنا على تحسين خدمة الدعم."
          : "⭐ Thank you for your feedback!\nYour response helps us improve our support service.";

        // Update parent message to confirmation and remove interactive buttons
        await interaction.editParent({
          components: [
            {
              type: 17,
              components: [
                { type: 10, content: confirmation }
              ]
            }
          ]
        });
      } catch (e) {
        console.error("[feedback] Failed to update feedback message:", e);
      }
    } catch (err) {
      console.error("[feedback] Error handling feedback interaction:", err);
    }
  }
};

