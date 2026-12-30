const moment = require("moment");
const checkAllow = require('../../../assets/command_allow');
moment.relativeTimeThreshold('ss', 's');
const disableSpams = require('../../../assets/spam_protection');
const bot = require("../../../base/bot");

module.exports = async function(msg,result,__){

	if (checkAllow(msg,result,"manageMessages","clear",result.moderation.roles, "mod") === true) {
		// SPAM DETECTOR
		if(disableSpams(msg.author.id+"clear",20,msg,__,result)) return;

		let waitMsg = "Deleting messages ...";
		const clearReply = await msg.reply({content: waitMsg, flags: 128});

		// END SPAM DETECTOR
		if(!msg.channel.permissionsOf(bot.user.id).has("manageMessages"))
			return msg.reply(__("clear_cant_description"));
		if(!msg.deleted) await msg.delete().catch(() => undefined);
		let limit = 100;
		let filter = (filteredMsg) => filteredMsg.content !== waitMsg;
		if(msg.args[1]) {
			if(isNaN(msg.args[1])) {
				filter = (filteredMsg) => {
					if(filteredMsg.content === waitMsg) return false;
					if(msg.mentions.map(user => user.id).includes(filteredMsg.author.id)) return true;
					else if(msg.args[1] === "bots" && filteredMsg.author.bot) return true;
					else return false;
				};
				if(msg.args[2] && !isNaN(msg.args[2])) limit = parseInt(msg.args[2]);
			} else {
				limit = parseInt(msg.args[1]);
			}
		}
		if(global.botnumber === 1 && limit > 500) limit = 500;
		if(limit < 1) return;

		let deletedMessages = await msg.channel.purge(limit + 1,filter);
		if(deletedMessages !== null) {
			clearReply.edit(`\`\`\`javascript\n${(deletedMessages == 1 ? __("clear_message_has",deletedMessages) : __("clear_messages_have",deletedMessages))}\`\`\``).then(newMsg => {
				setTimeout(function () {
					if(newMsg.channel.messages.has(newMsg.id) && !newMsg.deleted) newMsg.delete();
				}, 2500);});
		}

	}
};
