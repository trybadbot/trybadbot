const { Logger } = require('@ayanaware/logger');
const AutoDelete = require('../../assets/auto_delete');
const checkAllow = require('../../assets/command_allow');
const QRCode = require('qrcode');
const disableSpams = require('../../assets/spam_protection');
const logger = Logger.get();

module.exports = async (msg, result, __) => {
  if(checkAllow(msg, result,undefined,"short", undefined, "utility") === true) {
    if (disableSpams(msg.member.id + "short", 20, msg, __, result)) return;

    let toQR = msg.attachments[0]
      ? msg.attachments[0].url
      : msg.content.replace(msg.content.split(" ")[0], "").trim();

    if (!toQR) {
      return msg.reply(__("qr_url")).catch((err) => console.warn(err));
    }

    try {
      if(!msg.interactionCommand) {
				await msg.channel.sendTyping();
			} else {
				await msg.sendThinking();
			}
      const buffer = await QRCode.toBuffer(toQR, { type: "png" });
      const newMsg = await msg.reply(
      {},
        {
          file: buffer,
          name: "qrcode.png"
        }
    );


      AutoDelete.register(msg, newMsg, result.commands['short']);
    } catch (err) {
      logger.error("QR Error");
      logger.error(err);
      let error = typeof err === "string" ? err : err.toString();
      msg.reply(`**Error :** ${error || "QR Code could not be generated."}`)
        .catch((err) => console.warn(err));
    }
  }
};
