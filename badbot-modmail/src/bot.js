const Eris = require("eris");
const config = require("./config");

const bot = new Eris.CommandClient(`Bot ${config.token}`, {
  getAllUsers: true,
  restMode: true,
  allowedMentions: {
    everyone: false,
    users: true,
    roles: true,
  },
  intents: ["guilds", "guildMembers", "guildMessages", "guildMessageTyping", "directMessages", "directMessageTyping", "guildPresences", "messageContent"] // All required intents for Discord
}, {
  prefix: config.prefix,
  ignoreSelf: true,
  ignoreBots: true,
  defaultHelpCommand: false,
  defaultCommandOptions: {
    caseInsensitive: true,
    errorMessage: (msg, err) => {
      const { handleError } = require("./utils/utils");

      handleError(err);
      msg.channel.createMessage({
        embeds: [{
          color: 0xF04947,
          description: "❌ Command failed. See logs channel for more info.",
        }]
      }).catch(() => null);
    }
  },
  argsSplitter: (str) => str.split(" ")
});

module.exports = bot;
