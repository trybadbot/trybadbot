const config = require('../config.json');

const autoreaction = async (client, message) => {
  if (!config.autoreaction[message.channel.id]) return false;

  for (const reaction of config.autoreaction[message.channel.id]) {
    await message.react(reaction);
  }
  return true;
};

module.exports = autoreaction;
