const config = require('../config.json');

const checkStillSupport = async (client, userId) => {
  const { supportServerId, supportChannels } = config;
  const guild = client.guilds.cache.get(supportServerId);
  if (!guild) {
    console.log(`Guild with ID \`${supportServerId}\` not found!`);
    return false;
  }
  const supportMember = await guild.members.fetch(userId);
  if (!supportMember) {
    console.log(`Member with ID \`${userId}\` not found!`);
    return false;
  }
  return supportChannels.findIndex((c) =>
    supportMember.roles.cache.has(c.roleId)
  );
};

module.exports = checkStillSupport;
