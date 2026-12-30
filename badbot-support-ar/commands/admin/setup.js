const EmbedBuilder = require('../../utils/embedBuilder');
const config = require('../../config.json');

module.exports = {
  name: 'setup',

  async execute({ client, message }) {
    const { setup } = config;
    const info = Object.entries(setup);
    const embedBuilder = new EmbedBuilder(client);
    
    const components = [
      {
        type: 1,
        components: info.map(([key, value]) => {
          return {
            type: 2,
            style: 2,
            custom_id: `check_all_${key}`,
            emoji: value.emoji,
            label: value.name,
          };
        }),
      },
    ];

    const fields = info.map(([, value]) => {
      return {
        name: `${value.emoji} ${value.name}`,
        value: value.description,
        inline: false,
      };
    });

    const embed = embedBuilder.createBaseEmbed({
      title: 'نظام التحقق',
      description: 'مرحبًا, هذه الإعدادات تساعدك في البحث عن أهم الأمور المتعلقة في بادبوت .',
      fields,
      thumbnailURL: message.guild.iconURL({ dynamic: false }),
    });

    message.delete();
    return message.channel.send({ components, embeds: [embed] });
  },
};