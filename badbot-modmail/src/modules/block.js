const Eris = require("eris");
const attachments = require("../data/attachments");
const blocked = require("../data/blocked");
const config = require("../config");
const threadUtils = require("../utils/threadUtils");
const utils = require("../utils/utils");
const componentsV2 = require("../utils/componentsV2");

/**
 * @param {Eris.CommandClient} bot
 */
module.exports = bot => {
  threadUtils.addInboxServerCommand(bot, "block", async (msg, args, thread) => {
    const userId = (thread && thread.user_id) || utils.getUserMention(args.shift());
    if (! userId) return utils.postError(thread, "Please provide a user mention or ID!", null, msg);

    let user = bot.users.get(userId);
    if (! user) {
      user = await bot.getRESTUser(userId).catch(() => null);
      if (! user) return utils.postError(thread, "I can't find that user!", null, msg);
    }

    const isBlocked = await blocked.isBlocked(user.id);
    if (isBlocked) {
      // Fetch block record to include moderator and optional reason
      const knex = require("../knex");
      const componentsV2 = require("../utils/componentsV2");
      const row = await knex("blocked_users").where("user_id", user.id).first();

      const title = "🚫 **User Already Blocked**";
      const lines = [];
      lines.push({ type: 10, content: `**User:** ${user.username}` });
      if (row && row.blocked_by) {
        lines.push({ type: 10, content: `**Blocked By:** <@${row.blocked_by}>` });
      } else {
        lines.push({ type: 10, content: `**Blocked By:** Unknown` });
      }
      if (row && row.reason) {
        lines.push({ type: 10, content: `**Reason:** ${row.reason}` });
      }

      const payload = {
        components: [
          {
            type: 17,
            components: [
              { type: 10, content: title },
              { type: 14 },
              ...lines,
              { type: 14 },
              { type: 10, content: "This user cannot open support tickets until unblocked." }
            ]
          }
        ]
      };

      try {
        await componentsV2.sendComponentsV2Message(msg.channel.id, payload);
      } catch (err) {
        console.error("[block] Failed to send Components V2 blocked panel:", err);
        // Do not send legacy text response; just log the failure.
        return;
      }

      return;
    }

    const reason = args.join(" ").trim();

    if (thread) {
      let text = `You have been blocked from modmail${reason ? ` for: ${reason}` : "."}`;
      if (msg.attachments.length) await attachments.saveAttachmentsInMessage(msg);
      await thread.replyToUser(msg.member, text, msg.attachments, config.replyAnonDefault);
    }

    await blocked.block(user.id, `${user.username}`, msg.author.id, reason)
      .then(async () => {
        blocked.logBlock(user, msg.member, reason);

        // Build Components V2 success panel
        const title = "✅ **User Blocked**";
        const lines = [];
        lines.push({ type: 10, content: `**User:** ${user.username}` });
        lines.push({ type: 10, content: `**Blocked By:** <@${msg.author.id}>` });
        if (reason) lines.push({ type: 10, content: `**Reason:** ${reason}` });

        const payload = {
          components: [
            {
              type: 17,
              components: [
                { type: 10, content: title },
                { type: 14 },
                ...lines,
                { type: 14 },
                { type: 10, content: "This user can no longer open support tickets." }
              ]
            }
          ]
        };

        try {
          await componentsV2.sendComponentsV2Message(msg.channel.id, payload);
        } catch (err) {
          console.error("[block] Failed to send Components V2 block confirmation:", err);
        }

        // Moderation logging handled centrally by blocked.logBlock
      });
  });

  threadUtils.addInboxServerCommand(bot, "unblock", async (msg, args, thread) => {
    const userId = (thread && thread.user_id) || utils.getUserMention(args.shift());
    if (! userId) return utils.postError(thread, "Please provide a user mention or ID!", null, msg);

    let user = bot.users.get(userId);
    if (! user) {
      user = await bot.getRESTUser(userId).catch(() => null);
      if (! user) return utils.postError(thread, "I can't find that user!", null, msg);
    }

    const isBlocked = await blocked.isBlocked(user.id);
    if (! isBlocked) {
      // Send Components V2 panel indicating user is not blocked
      const payload = {
        components: [
          {
            type: 17,
            components: [
              { type: 10, content: "⚠️ **User Not Blocked**" },
              { type: 14 },
              { type: 10, content: `**User:** ${user.username}` },
              { type: 14 },
              { type: 10, content: "This user is not currently blocked from modmail." }
            ]
          }
        ]
      };
      try {
        await componentsV2.sendComponentsV2Message(msg.channel.id, payload);
      } catch (err) {
        console.error("[block] Failed to send Components V2 'not blocked' panel:", err);
      }
      return;
    }

    let reason = args.join(" ").trim();

    // Fetch existing blocked record before deletion to show history
    const knex = require("../knex");
    const prev = await knex("blocked_users").where("user_id", userId).first();

    await blocked.unblock(userId)
      .then(async () => {
        blocked.logBlock(user, msg.member, reason, true);

        // Build Components V2 unblock confirmation with historical info
        const title = "✅ **User Unblocked**";
        const lines = [];
        lines.push({ type: 10, content: `**User:** ${user.username}` });
        if (prev && prev.blocked_by) {
          lines.push({ type: 10, content: `**Previously Blocked By:** <@${prev.blocked_by}>` });
        }
        if (prev && prev.reason) {
          lines.push({ type: 10, content: `**Reason:** ${prev.reason}` });
        }

        const payload = {
          components: [
            {
              type: 17,
              components: [
                { type: 10, content: title },
                { type: 14 },
                ...lines,
                { type: 14 },
                { type: 10, content: "This user can now open support tickets again." }
              ]
            }
          ]
        };

        try {
          await componentsV2.sendComponentsV2Message(msg.channel.id, payload);
        } catch (err) {
          console.error("[block] Failed to send Components V2 unblock confirmation:", err);
          // Do not send legacy success message per request.
        }
        // Moderation logging handled centrally by blocked.logBlock
      });
  });
};
