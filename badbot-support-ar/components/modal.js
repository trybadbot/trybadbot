const addSupportActive = require('../utils/addSupportActive');
const config = require('../config.json');

module.exports = {
  //////////////////////////////////////////
  'check-support': async ({ interaction, client }) => {
    const reason = interaction.components.map((i) => i.components[0])[0].value;
    const [, , , infoIndex] = interaction.customId.split('_');
    if (!infoIndex)
      return interaction.update({
        content: 'حدث خطأ غير متوقع.',
        components: [],
      });
    const info = config.supportChannels[parseInt(infoIndex)];
    await interaction.update({
      content: `تم تأكيد وجودك.\السبب الحالي لعدم المساعدة: \`${reason}\``,
      components: [],
    });
    addSupportActive(interaction, { roleId: info.roleId, reason });
    console.log(reason);
  },
  //////////////////////////////////////////
  check: async ({ interaction, client }) => {
    const [, , type] = interaction.customId.split('_');
    const info = config.setup[type];
    if (!info) {
      console.log('info not found for the type', type);
      return await interaction.reply({
        content: `> I can't find this check type, please contact admin to solve this problem.`,
        ephemeral: true,
      });
    }
    const value = interaction.components.map((i) => i.components[0])[0].value;
    console.log(interaction.user.id, type, value);
    const method = require(`../functions/${type}.js`);
    const res = await method(client, value);
    return interaction.reply({ content: res, ephemeral: true });
  },
  //////////////////////////////////////////
};
