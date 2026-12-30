module.exports = {
  name: 'lock',
  async execute({ message, args }) {
    const channel =
      message.mentions.channels.first() ||
      message.guild.channels.cache.get(args[0]) ||
      message.channel;
    const options = {
      Connect: false,
      SendMessages: false,
    };
    ///
    await channel.permissionOverwrites.edit(channel.guild.id, options, {
      reason: `By: ${message.author.tag}`,
    });
    ///
    return message.reply({
      content: `> **${channel} locked :lock:.**`,
    });
  },
};
