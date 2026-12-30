const threadUtils = require("../utils/threadUtils");
const utils = require("../utils/utils");

/**
 * @param {Eris.CommandClient} bot
 */
module.exports = (bot) => {
  // Reset language for the current thread user
  threadUtils.addInboxServerCommand(bot, "resetlang", async (msg, args, thread) => {
    if (!thread) {
      return bot.createMessage(msg.channel.id, "❌ This command can only be used in a thread channel!");
    }

    // Check if user is a developer
    if (!utils.isDev(msg.member)) {
      return bot.createMessage(msg.channel.id, "❌ This command is only available for developers!");
    }

    const userId = thread.user_id;

    try {
      // Delete the user's language preference
      const knex = require("../knex");
      await knex("user_languages").where("user_id", userId).del();

      bot.createMessage(msg.channel.id, `✅ Language preference has been reset for <@${userId}>.\nThey will be asked to select their language again on their next message.`);
    } catch (err) {
      bot.createMessage(msg.channel.id, "❌ Failed to reset language preference. The user may not have a language set.");
    }
  });

  // Reset language by user ID (can be used anywhere)
  threadUtils.addInboxServerCommand(bot, "resetlangid", async (msg, args, thread) => {
    // Check if user is a developer
    if (!utils.isDev(msg.member)) {
      return bot.createMessage(msg.channel.id, "❌ This command is only available for developers!");
    }

    const userId = args[0];
    if (!userId) {
      return bot.createMessage(msg.channel.id, "❌ Please provide a user ID!\nUsage: `!resetlangid <user_id>`");
    }

    try {
      const knex = require("../knex");
      const deleted = await knex("user_languages").where("user_id", userId).del();

      if (deleted > 0) {
        bot.createMessage(msg.channel.id, `✅ Language preference has been reset for user ID: \`${userId}\`.\nThey will be asked to select their language again on their next message.`);
      } else {
        bot.createMessage(msg.channel.id, `❌ No language preference found for user ID: \`${userId}\``);
      }
    } catch (err) {
      bot.createMessage(msg.channel.id, "❌ Failed to reset language preference.");
    }
  });
};

