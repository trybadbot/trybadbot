const Eris = require("eris");
const threadUtils = require("../utils/threadUtils");
const utils = require("../utils/utils");
const componentsV2 = require("../utils/componentsV2");
const fs = require("fs");
const config = require("../config");
const knex = require("../knex");

// Moderation log channel for purge logs
const MOD_LOG_CHANNEL_ID = config.purgeLogChannelId;

/**
 * @param {Eris.CommandClient} bot
 */
module.exports = bot => {
  threadUtils.addInboxServerCommand(bot, "purge", async (msg, args, thread) => {
    if (! thread) return;
    // Require a dedicated role to run purge
    const requiredRole = config.purgeCommandRoleId;
    if (!requiredRole) {
      console.warn("[PURGE] purgeCommandRoleId not configured; purge command disabled.");
      return;
    }
    if (!msg.member || !msg.member.roles || !msg.member.roles.includes(requiredRole)) return;
    if (! args[0] || isNaN(Number(args[0]))) return thread.postSystemMessage("Please provide a number of messages to purge!");

    // @ts-ignore
    const channel = await thread.getDMChannel();
    if (! channel || ! channel.id) {
      return thread.postSystemMessage("Error getting DM Channel");
    }

    const msgs = await bot.getMessages(channel.id, { limit: 100 });
    // Select bot messages authored by the bot, up to requested amount
    const amount = Math.max(0, Math.min(100, parseInt(args[0], 10)));
    const selected = msgs.filter(m => m.author && m.author.id === bot.user.id)
      .slice(0, amount);

    if (selected && selected.length) {
      // Capture message details before deletion (resolve real staff authors from DB when possible)
      const deletedMessages = await Promise.all(selected.map(async (m) => {
        const rawContent = (m.content && m.content.trim()) ? m.content.trim() : "";

        // Detect modmail relay format anywhere in the content: (username) Staff: message
        const relayMatch = rawContent.match(/\(([^)]+)\)\s*Staff:\s*(.*)$/i);
        if (relayMatch) {
          const relayAuthor = relayMatch[1].trim();
          const relayMessage = relayMatch[2] && relayMatch[2].trim() ? relayMatch[2].trim() : "[empty]";
          return {
            id: m.id,
            authorName: relayAuthor,
            authorId: null,
            content: relayMessage
          };
        }

        // If the message author is the bot, try to resolve the real staff author from thread_messages DB
        let resolvedAuthorId = (m.author && m.author.id) ? m.author.id : null;
        let resolvedAuthorName = null;
        if (resolvedAuthorId === bot.user.id) {
          try {
            const dbRow = await knex("thread_messages")
              .where("thread_message_id", m.id)
              .orWhere("dm_message_id", m.id)
              .first();
            if (dbRow && dbRow.user_id) {
              resolvedAuthorId = dbRow.user_id;
              // Try to get username from cache or REST
              const cached = (bot.users && typeof bot.users.get === "function") ? bot.users.get(resolvedAuthorId) : null;
              if (cached && cached.username) {
                resolvedAuthorName = cached.username;
              } else {
                try {
                  const restUser = await bot.getRESTUser(resolvedAuthorId).catch(() => null);
                  if (restUser && restUser.username) resolvedAuthorName = restUser.username;
                } catch (e) {}
              }
            }
          } catch (e) {
            console.error("[purge] Failed to lookup thread_messages for message:", m.id, e);
          }
        }

        const authorId = resolvedAuthorId;
        const authorName = resolvedAuthorName
          || (m.member && m.member.nick)
          || (m.author && (m.author.global_name || m.author.globalName))
          || (m.author && m.author.username)
          || authorId;
        const content = rawContent || (m.attachments && m.attachments.length ? "[attachment]" : "[empty]");
        return {
          id: m.id,
          authorName,
          authorId,
          content
        };
      }));

      try {
        const count = deletedMessages.length;
        // For each message: try to mark it as deleted inside the staff thread.
        // We will locate the corresponding thread_message_id in the DB and edit that message.
        for (let d of deletedMessages) {
          try {
            // Lookup mapping in DB: try dm_message_id or thread_message_id
            let threadMessageId = null;
            try {
              const dbRow = await knex("thread_messages")
                .where("dm_message_id", d.id)
                .orWhere("thread_message_id", d.id)
                .first();
              if (dbRow && dbRow.thread_message_id) {
                threadMessageId = dbRow.thread_message_id;
              }
            } catch (dbErr) {
              console.error("[purge] DB lookup failed for message mapping:", dbErr);
            }

            // Determine which channel/message ID to edit: prefer thread channel edit if mapping found
            const editChannelId = (threadMessageId && thread && thread.channel_id) ? thread.channel_id : channel.id;
            const editMessageId = threadMessageId || d.id;

            const original = await bot.getMessage(editChannelId, editMessageId).catch(() => null);
            if (original) {
              try {
                const origContent = (original.content && original.content.trim()) ? original.content.trim() : "";
                const updatedContent = origContent
                  ? `${origContent}\n-# Message Deleted`
                  : "-# Message Deleted";
                // Edit the message to append deletion marker; do not remove embeds/attachments
                await bot.editMessage(editChannelId, editMessageId, { content: updatedContent }).catch(() => null);
              } catch (e) {
                console.error("[purge] Failed to mark message as deleted:", e);
              }
            } else {
              // Could not fetch the message to edit; log and continue
              console.warn("[purge] Could not fetch message to redact:", editChannelId, editMessageId);
            }
          } catch (e) {
            console.error("[purge] Error while attempting to mark message as deleted:", e);
          }
          // After redacting the staff-thread message, delete the original DM message so it no longer appears to the user.
          try {
            if (d.id) {
              await bot.deleteMessage(channel.id, d.id).catch(() => null);
            }
          } catch (delErr) {
            console.error("[purge] Failed to delete DM message:", delErr);
          }
        }

        // Send a minimal Components V2 confirmation reply to the moderator command message
        try {
          const confirmPayload = {
            message_reference: { message_id: msg.id },
            components: [
              {
                type: 17,
                components: [
                  { type: 10, content: `🧹 Deleted ${count} message(s).` }
                ]
              }
            ]
          };
          await componentsV2.sendComponentsV2Message(msg.channel.id, confirmPayload);
        } catch (err) {
          console.error("[purge] Failed to send purge confirmation:", err);
          // Fallback to previous behavior
          utils.postSuccess(thread, `Purged \`${count}\` message(s).`);
        }

        // Build log text (oldest first)
        const fullLogLines = deletedMessages.slice().reverse().map(m => {
          const name = m.authorName || (m.author && m.author.username) || "Unknown";
          if (m.authorId) {
            return `${name} (${m.authorId}): ${m.content}`;
          } else {
            return `${name}: ${m.content}`;
          }
        });
        const fullLogText = fullLogLines.join("\n");

        // Prepare panel content (limit to first 25 entries)
        const panelLines = fullLogLines.slice(0, 25).join("\n") || "No messages captured.";

        const channelMentionId = thread && thread.channel_id ? thread.channel_id : (msg.channel && msg.channel.id ? msg.channel.id : channel.id);

        const panelPayload = {
          components: [
            {
              type: 17,
              components: [
                { type: 10, content: "🧹 **Messages Purged**" },
                { type: 14 },
                { type: 10, content: `**Moderator:** <@${msg.author.id}>` },
                { type: 10, content: `**Channel:** <#${channelMentionId}>` },
                { type: 10, content: `**Deleted Messages:** ${count}` },
                { type: 14 },
                { type: 10, content: panelLines }
              ]
            }
          ]
        };

        // Send logs to configured purge log channel
        const logChannelId = config.purgeLogChannelId;
        if (!logChannelId) {
          console.warn("[PURGE LOG] purgeLogChannelId not configured; skipping purge log.");
          return;
        }

        // If more than 25 messages, upload full log as .txt attachment first
        if (deletedMessages.length > 25) {
          try {
            const fileName = `purged-${thread.id || "thread"}-${Date.now()}.txt`;
            await bot.createMessage(logChannelId, {
              content: `Full purge log for <#${channelMentionId}> (Moderator: <@${msg.author.id}>)`
            }, { file: Buffer.from(fullLogText, "utf8"), name: fileName });
          } catch (err) {
            console.error("[purge] Failed to upload full purge log file:", err);
          }
        }

        // Send panel to configured moderation log channel
        try {
          await componentsV2.sendComponentsV2Message(logChannelId, panelPayload);
        } catch (err) {
          console.error("[purge] Failed to send purge panel to moderation log channel:", err);
        }
      } catch (err) {
        utils.postError(thread, `Error deleting messages: ${err.message}`);
      }
    } else {
      utils.postError(thread, "I couldn't find any messages to delete.");
    }
  });

  bot.registerCommandAlias("p", "purge");

  threadUtils.addInboxServerCommand(bot, "undo", async (msg, args, thread) => {
    if (! thread) return;

    // @ts-ignore
    const channel = await thread.getDMChannel();
    if (! channel || ! channel.id) {
      return utils.postError(thread, "Error getting DM Channel");
    }

    const messages = await bot.getMessages(channel.id, { limit: 100 });
    const message = messages.filter(m => m.author.id === bot.user.id)[0];

    if (message) {
      try {
        await bot.deleteMessage(channel.id, message.id);
        utils.postSuccess(thread, "Purged `1` message.");
      } catch (err) {
        utils.postError(thread, `Error deleting messages: ${err.message}`);
      }
    } else {
      utils.postError(thread, "I couldn't find a message to delete.");
    }
  });
};
