const SupportActive = require('../database/models/supportActive');
const sendCheckMessage = require('./sendCheckMessage');

const addSupportActive = async (interaction, data) => {
  const isActive = process.activeSupports.get(interaction.user.id);
  interaction.author = interaction.user;
  const setSupportTimeout = () =>
    process.activeSupports.set(
      interaction.user.id,
      setTimeout(() => sendCheckMessage(interaction), 60000 * 10) // 10 minutes
    );

  if (isActive) clearTimeout(isActive);
  setSupportTimeout();

  await SupportActive.create({
    roleId: data.roleId,
    reason: data.reason,
    supportId: interaction.user.id,
  });
  return true;
};

module.exports = addSupportActive;
