const Eris = require("eris");
const config = require("../config");
const threads = require("../data/threads");

/**
 * @param {Eris.CommandClient} bot
 */
module.exports = bot => {
  // Typing proxy: forwarding typing events between the DM and the modmail thread
  if (config.typingProxy || config.typingProxyReverse) {
    bot.on("typingStart", async (channel, user) => {
      if (config.typingProxy && ! channel.guild) {
        // Find an inbox guild the bot is in for mapping username -> channel
        let mailGuild;
        try {
          mailGuild = await require("../utils/utils").getInboxGuild();
        } catch (e) {
          mailGuild = null;
        }
        const foundUser = mailGuild && mailGuild.channels && mailGuild.channels.find((c) => c.name.startsWith(user.username));
        if (! foundUser) return;

        const thread = await threads.findOpenThreadByUserId(user.id);
        if (! thread) return;

        await bot.sendChannelTyping(thread.channel_id)
          .catch(() => null);
      } else if (config.typingProxyReverse && channel.type === 0 && ! user.bot) {
        const thread = await threads.findByChannelId(channel.id);
        if (! thread) return;

        const dmChannel = await thread.getDMChannel();
        if (! dmChannel) return;

        await bot.sendChannelTyping(dmChannel.id)
          .catch(() => null);
      }
    });
  }
};
