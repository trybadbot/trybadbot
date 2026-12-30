const Eris = require("eris");

/**
 * @param {Eris.CommandClient} bot
 */
module.exports = bot => {
  bot.registerCommand("restart", (msg) => {
    bot.createMessage(msg.channel.id, "Restarting...").then(() => process.exit(1));
  }, {
    requirements: { // TODO Check if promisable void
      custom: (msg) => msg.member.roles.some((r) => ["1231357878397304944"].includes(r))
    }
  });
};
