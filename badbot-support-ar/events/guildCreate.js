const config = require('../config.json');

module.exports = async (client, guild) => {
  if (!config.servers.includes(guild.id)) return await guild?.leave();
};
