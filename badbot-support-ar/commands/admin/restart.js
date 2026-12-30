module.exports = {
  name: 'restart',

  async execute({ client, message }) {
    let token = client.token;
    const msg = await message.channel.send({
      content: ':timer: Restarting...',
    });
    client.destroy();
    await client.login(token);
    await msg.edit({
      content: 'DONE!',
    });
    token = null;
  },
};
