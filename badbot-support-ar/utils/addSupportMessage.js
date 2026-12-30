const SupportMessages = require('../database/models/supportMessages');
const sendCheckMessage = require('./sendCheckMessage');

const addSupportMessage = async (message, data) => {
  const isActive = process.activeSupports.get(message.author.id);
  const setSupportTimeout = () =>
    process.activeSupports.set(
      message.author.id,
      setTimeout(() => sendCheckMessage(message), 60000 * 10) // 10 minutes
    );

  if (isActive) clearTimeout(isActive);
  setSupportTimeout();

  await SupportMessages.create({
    roleId: data.roleId,
    supportId: message.author.id,
  });
  return true;
};

module.exports = addSupportMessage;
