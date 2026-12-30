const config = require('../config.json');

const checkSupportServer = (client, message) => {
  const { supportServerId, supportChannels } = config;
  if (message.guild.id !== supportServerId) return;
  return supportChannels.find(
    (c) =>
      c.channelId == message.channel.id &&
      message.member.roles.cache.has(c.roleId)
  );
};

module.exports = checkSupportServer;
