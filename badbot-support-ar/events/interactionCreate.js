module.exports = async (client, interaction) => {
  ////////////////////////////////
  const [buttonId, memberId] = interaction.customId.split('_');
  if (memberId != 'all' && interaction.user.id !== memberId) return;
  ////////////////////////////////
  let path = null;
  if (interaction.isButton()) path = require('../components/button.js');
  else if (interaction.isModalSubmit())
    path = require('../components/modal.js');
  ////////////////////////////////
  if (path) await path[buttonId]({ interaction, client });
  ////////////////////////////////
};
