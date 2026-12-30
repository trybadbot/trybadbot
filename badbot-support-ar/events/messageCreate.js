const { Collection, PermissionsBitField } = require('discord.js');
const config = require('../config.json');
const autoreaction = require('../functions/autoreaction.js');
const addSupportMessage = require('../utils/addSupportMessage.js');
const checkSupportServer = require('../utils/checkSupportServer.js');

module.exports = async (client, message) => {
  //
  if (!message.guild || message.author.bot) return;
  if (!config.servers.includes(message.guild.id))
    return await message.guild?.leave();
  const checkSupport = checkSupportServer(client, message);
  if (checkSupport) {
    console.log(`[SUPPORT] ${message.author.tag} (${message.author.id}).`);
    await addSupportMessage(message, checkSupport);
    return;
  }
  // console.log(`[MESSAGE] ${message.author.tag} (${message.author.id})`);
  await autoreaction(client, message);
  // Your Prefix
  const prefix = '';
  if (!message.content?.startsWith(prefix)) return;
  const args = message.content.slice(prefix.length).trim().split(/ +/);
  const commandName = args.shift().toLowerCase();
  // try find command
  const command =
    client.commands.get(commandName) ||
    client.commands.find(
      (cmd) => cmd.aliases && cmd.aliases.includes(commandName)
    );
  // if not found return
  if (!command) return;
  if (
    command.cmdType === 'staff' &&
    !message.member.roles.cache.has(config.badbotStaffRoleId)
  )
    return;
  else if (
    command.cmdType === 'admin' &&
    !message.member.permissions.has(PermissionsBitField.Flags['Administrator'])
  )
    return;
  // check for command cooldown
  if (!client.cooldowns.has(command.name)) {
    client.cooldowns.set(command.name, new Collection());
  }
  const now = Date.now(),
    timestamps = client.cooldowns.get(command.name),
    cooldownAmount = (command.cooldown || 3) * 1000;
  // if user is in   cooldown send message
  if (timestamps.has(message.author.id)) {
    const expirationTime = timestamps.get(message.author.id) + cooldownAmount;
    if (now < expirationTime) {
      const timeLeft = (expirationTime - now) / 1000;
      return (
        message
          ?.reply({
            content: `Wait **${timeLeft.toFixed(1)}** Seconds`,
          })
          // delete user message and the reply message after 1 second
          .then((msg) => {
            message.delete().catch(() => {});
            setTimeout(() => msg?.delete().catch(() => {}), 1000);
          })
          .catch(() => {})
      );
    }
  }
  // set user cooldown
  timestamps.set(message.author.id, now);
  // delete user cooldown after cooldown time
  setTimeout(() => timestamps.delete(message.author.id), cooldownAmount);

  try {
    // execute command
    command.execute({ client, message, args });
  } catch (error) {
    console.error(error);
    message.channel.send({
      content: '> Error 🙄',
    });
  }
};
