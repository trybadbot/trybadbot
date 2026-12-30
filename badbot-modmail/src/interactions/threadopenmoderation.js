const Eris = require("eris");
const { createThreadFromInteraction, awaitingOpen } = require("../main");
const components = require("../utils/components");
const bot = require("../bot");
const main = require("../main");
const utils = require("../utils/utils");

module.exports = {
  name: "threadopenmoderation",
  type: Eris.Constants.InteractionTypes.MESSAGE_COMPONENT,
  /**
   * @param {Eris.ComponentInteraction} interaction
   * @param {String} customID
   */
  handler: async (interaction, customID) => {
    const { message } = interaction;

    if (! ("user" in interaction)) {
      throw new Error(`Unexpected channel type ${message.channel.type} from ${message.jumpLink}`);
    }
    const opening = awaitingOpen.get(message.channel.id);
    if (! opening || Date.now() - opening.timestamp > 300000) {
      return utils.postInteractionInfo(interaction, "Thread creation timed out. Please send another message and try again.", null, true);
    }

    switch (customID) {
      case "reportUser": {
        await bot.createInteractionResponse(interaction.id, interaction.token, {
          type: 9,
          data: components.reportUserModal
        });
        break;
      }
      case "dynoImp": {
        await utils.postInteractionInfo(interaction, "To report a BadBot impersonator, please report the user to discord. If you are unsure how to do so, follow the directions in [This Link](https://discord.com/safety/360044103651-reporting-abusive-behavior-to-discord)\n\nThank you for taking time to report BadBot impostors, we really appreciate it!");
        break;
      }
      case "banAppeal": {
        await utils.postInteractionInfo(interaction, "If you're looking to appeal a ban, you can fill out the form below. Our moderation team will review and resolve it as quickly as we can.\n\nhttps://forms.gle/82VzjkXcR2pkA6VT7");
        break;
      }
      case "cancel": {
        await utils.postInteractionSuccess(interaction, "Thread creation cancelled. Your message has not been forwarded to staff.\nIf you would like to open a thread please send a new message.");
        break;
      }
      case "muteAppeal":
      case "idfk": {
        await createThreadFromInteraction(interaction, opening, null, "Moderation Help");
        break;
      }
      default: {
        main.awaitingOpen.delete(message.channel.id);
        return utils.postInteractionError(interaction, "Unknown selection. Please send another message and try again.", null, true);
      }
    }
    if (customID !== "reportUser") awaitingOpen.delete(message.channel.id);
  }
};
