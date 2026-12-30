module.exports = {
    name: "ping",
    async execute({ client, message, args, Discord }) {
        const embed = new Discord.EmbedBuilder()
            .setColor('Random')
            .setTitle('Pong! 🏓')
            .setDescription('Calculating latency...')
            .setTimestamp();

        const m = await message.channel.send({ embeds: [embed] });
        const latency = m.createdTimestamp - message.createdTimestamp;
        const apiLatency = Math.round(client.ws.ping);

        embed.setDescription(`**Latency:** ${latency}ms\n**API Latency:** ${apiLatency}ms`);
        m.edit({ embeds: [embed] });
    },
};
