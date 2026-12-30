const checkAllow = require('../../assets/command_allow');
const { database } = require('../../base/prisma');
const { redis } = require('../../base/redis');

module.exports = async (msg, result, __) => {
  if (checkAllow(msg, result, 'administrator', 'prefix') !== true) return;
  if (msg.args[2]) return msg.reply(':rolling_eyes: - **Prefix cannot contain spaces.**');

  // Respond to user as there is a 99% chance the db changes will work as expected.
  // Early response means users think badbot is very fast :wink:
  await msg.addReaction('👌').catch((err) => msg.reply(':ok_hand:'));
  // Now modify the changes in cache
  await redis.del(`guild_${msg.channel.guild.id}`);
  // Update the db with new prefix
  return await database.guild.update({ where: { id: msg.channel.guild.id }, data: { prefix: msg.args[1] } });
};
