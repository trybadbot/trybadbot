module.exports = {
  name: 'ping',
  async execute({ client, message }) {
    return message.channel.send({ content: `Pong! ${client.ws.ping}ms` });
  },
};
