const Eris = require("eris");
const moment = require("moment");
const knex = require("../knex");
const utils = require("../utils/utils");

/**
 * Checks whether userId is blocked
 * @param {String} userId
 * @returns {Promise<Boolean>}
 */
async function isBlocked(userId) {
  const row = await knex("blocked_users")
    .where("user_id", userId)
    .first();

  return !! row;
}

/**
 * Blocks the given userId
 * @param {String} userId
 * @param {String} userName
 * @param {String} blockedBy
 * @returns {Promise<number[]>}
 */
async function block(userId, userName = "", blockedBy = null, reason = null) {
  if (await isBlocked(userId)) return;

  const row = {
    user_id: userId,
    user_name: userName,
    blocked_by: blockedBy,
    blocked_at: moment.utc().format("YYYY-MM-DD HH:mm:ss")
  };
  if (reason) row.reason = reason;

  return knex("blocked_users")
    .insert(row);
}

/**
 * Unblocks the given userId
 * @param {String} userId
 * @returns {Promise<number>}
 */
async function unblock(userId) {
  return knex("blocked_users")
    .where("user_id", userId)
    .delete();
}

/**
 * Logs the block/unblock to the logging channel
 * @param {Eris.User} user
 * @param {Eris.Member} moderator
 * @param {String} reason
 * @param {Boolean} isUnblock
 */
function logBlock(user, moderator, reason, isUnblock = false) {
  // Send moderation log using Components V2 to configured moderationLogChannelId
  const componentsV2 = require("../utils/componentsV2");
  const config = require("../config");

  const title = isUnblock ? "🔓 **User Unblocked**" : "🚫 **User Blocked**";
  const lines = [];
  lines.push({ type: 10, content: `**User:** ${user.username}` });
  lines.push({ type: 10, content: `**Moderator:** ${moderator ? `<@${moderator.id}>` : "Unknown"}` });
  lines.push({ type: 10, content: `**Reason:** ${reason ? reason : "No Reason Given"}` });

  const payload = {
    components: [
      {
        type: 17,
        components: [
          { type: 10, content: title },
          { type: 14 },
          ...lines,
          { type: 14 },
          { type: 10, content: `**User ID:** ${user.id}` }
        ]
      }
    ]
  };

  if (!config.moderationLogChannelId) {
    console.warn("[blocked.logBlock] moderationLogChannelId is not configured; skipping moderation log.");
    return;
  }

  componentsV2.sendComponentsV2Message(config.moderationLogChannelId, payload).catch(err => {
    console.error("[blocked.logBlock] Failed to send Components V2 moderation log:", err);
  });
}

module.exports = {
  isBlocked,
  block,
  unblock,
  logBlock
};
